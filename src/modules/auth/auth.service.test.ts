import { describe, expect, it, vi } from 'vitest';
import type { Logger } from 'pino';
import { fakeDb, fakeTxRunner } from '../../../test/helpers/fakes.js';
import { ForbiddenError, UnauthorizedError } from '../../shared/errors/index.js';
import type { Mailer } from '../../shared/mailer.js';
import type { AuthRepository } from './auth.repository.js';
import { createAuthService, createAuthUserLoader } from './auth.service.js';

const user = {
  id: 7,
  employeeCode: 'SALE-01',
  email: 'sale01@bbk.local',
  passwordHash: 'hash',
  status: 'ACTIVE',
};

function setup(found: typeof user | undefined, passwordOk = true) {
  const repo = {
    findByLogin: vi.fn().mockResolvedValue(found),
    touchLastLogin: vi.fn().mockResolvedValue(undefined),
  } as unknown as AuthRepository;
  const tx = fakeTxRunner();
  const service = createAuthService({
    db: fakeDb,
    runInTx: tx.runInTx,
    repo,
    passwords: { compare: vi.fn().mockResolvedValue(passwordOk), hash: vi.fn() },
    tokens: { sign: () => ({ token: 'jwt', expiresIn: '8h' }) },
    resetTokens: { sign: vi.fn(), verify: vi.fn() },
    mailer: { send: vi.fn().mockResolvedValue(true) } satisfies Mailer,
    logger: { error: vi.fn(), warn: vi.fn() } as unknown as Logger,
    frontendUrl: 'http://localhost:5173',
  });
  return { service, repo, tx };
}

describe('auth.service.login', () => {
  it('returns a token and records last_login_at in a transaction acted by the user', async () => {
    const { service, repo, tx } = setup(user);
    await expect(service.login({ login: 'SALE-01', password: 'x' })).resolves.toEqual({
      accessToken: 'jwt',
      tokenType: 'Bearer',
      expiresIn: '8h',
    });
    expect(repo.touchLastLogin).toHaveBeenCalledOnce();
    expect(tx.actors).toEqual([7]);
  });

  it('rejects unknown users, users without password and wrong passwords with 401', async () => {
    await expect(setup(undefined).service.login({ login: 'x', password: 'x' })).rejects.toThrow(
      UnauthorizedError,
    );
    await expect(
      setup({ ...user, passwordHash: null } as never).service.login({ login: 'x', password: 'x' }),
    ).rejects.toThrow(UnauthorizedError);
    await expect(setup(user, false).service.login({ login: 'x', password: 'x' })).rejects.toThrow(
      UnauthorizedError,
    );
  });

  it.each(['LOCKED', 'INACTIVE'])('rejects %s accounts with 403', async (status) => {
    const { service, repo } = setup({ ...user, status });
    await expect(service.login({ login: 'x', password: 'x' })).rejects.toThrow(ForbiddenError);
    expect(repo.touchLastLogin).not.toHaveBeenCalled();
  });
});

describe('createAuthUserLoader', () => {
  it('loads active users with their permission set', async () => {
    const repo = {
      findActiveUser: vi.fn().mockResolvedValue({ id: 7, employeeCode: 'SALE-01' }),
      listPermissionCodes: vi.fn().mockResolvedValue(['quotation.manage']),
    } as unknown as AuthRepository;
    const loaded = await createAuthUserLoader({ db: fakeDb, repo })(7);
    expect(loaded?.permissions.has('quotation.manage')).toBe(true);
  });

  it('returns undefined for locked/missing users', async () => {
    const repo = { findActiveUser: vi.fn().mockResolvedValue(undefined) } as unknown as AuthRepository;
    await expect(createAuthUserLoader({ db: fakeDb, repo })(7)).resolves.toBeUndefined();
  });
});

const resetUser = {
  id: 7,
  email: 'sale01@bbk.local',
  firstName: 'Lan',
  middleName: null,
  lastName: 'Nguyễn',
  passwordHash: 'old-hash',
};

function setupForgot(found: typeof resetUser | undefined) {
  const repo = {
    findByEmail: vi.fn().mockResolvedValue(found),
    updatePasswordHash: vi.fn().mockResolvedValue(true),
  } as unknown as AuthRepository;
  const tx = fakeTxRunner();
  const hash = vi.fn().mockResolvedValue('new-hash');
  const resetTokens = { sign: vi.fn().mockReturnValue('reset-token'), verify: vi.fn() };
  const mailer = { send: vi.fn().mockResolvedValue(true) } satisfies Mailer;
  const logger = { error: vi.fn(), warn: vi.fn() } as unknown as Logger;
  const service = createAuthService({
    db: fakeDb,
    runInTx: tx.runInTx,
    repo,
    passwords: { compare: vi.fn(), hash },
    tokens: { sign: () => ({ token: 'jwt', expiresIn: '8h' }) },
    resetTokens,
    mailer,
    logger,
    frontendUrl: 'http://localhost:5173',
  });
  return { service, repo, tx, hash, resetTokens, mailer, logger };
}

describe('auth.service.forgotPassword', () => {
  it('generates a reset token and emails a reset link', async () => {
    const { service, repo, resetTokens, hash, mailer } = setupForgot(resetUser);
    const result = await service.forgotPassword({ email: 'sale01@bbk.local' });

    expect(result.message).toBe('Link đặt lại mật khẩu đã được gửi đến email của bạn');
    expect(resetTokens.sign).toHaveBeenCalledWith(7);
    expect(mailer.send).toHaveBeenCalledWith(
      expect.objectContaining({
        to: 'sale01@bbk.local',
        subject: 'Đặt lại mật khẩu BBK Travel',
        html: expect.stringContaining('/reset-password?token=reset-token'),
      }),
    );
    expect(hash).not.toHaveBeenCalled();
    expect(repo.updatePasswordHash).not.toHaveBeenCalled();
  });

  it('throws 404 when the email is unknown', async () => {
    const { service, resetTokens, mailer } = setupForgot(undefined);
    await expect(service.forgotPassword({ email: 'nope@bbk.local' })).rejects.toMatchObject({
      statusCode: 404,
      message: 'Email không tồn tại trong hệ thống',
    });
    expect(resetTokens.sign).not.toHaveBeenCalled();
    expect(mailer.send).not.toHaveBeenCalled();
  });

  it('still resolves when email delivery fails', async () => {
    const { service, resetTokens, mailer, logger } = setupForgot(resetUser);
    mailer.send = vi.fn().mockRejectedValue(new Error('SMTP down'));

    await expect(service.forgotPassword({ email: 'sale01@bbk.local' })).resolves.toEqual({
      message: 'Link đặt lại mật khẩu đã được gửi đến email của bạn',
    });
    expect(resetTokens.sign).toHaveBeenCalledOnce();
    expect(logger.error).toHaveBeenCalledOnce();
  });
});

describe('auth.service.resetPassword', () => {
  function setupReset(verifyResult: number | null, updated = true) {
    const repo = {
      updatePasswordHash: vi.fn().mockResolvedValue(updated),
    } as unknown as AuthRepository;
    const tx = fakeTxRunner();
    const hash = vi.fn().mockResolvedValue('new-hash');
    const resetTokens = { sign: vi.fn(), verify: vi.fn().mockReturnValue(verifyResult) };
    const service = createAuthService({
      db: fakeDb,
      runInTx: tx.runInTx,
      repo,
      passwords: { compare: vi.fn(), hash },
      tokens: { sign: () => ({ token: 'jwt', expiresIn: '8h' }) },
      resetTokens,
      mailer: { send: vi.fn() } satisfies Mailer,
      logger: { error: vi.fn(), warn: vi.fn() } as unknown as Logger,
      frontendUrl: 'http://localhost:5173',
    });
    return { service, repo, tx, hash, resetTokens };
  }

  it('hashes the new password and updates it in a transaction', async () => {
    const { service, repo, tx, hash, resetTokens } = setupReset(7);
    const result = await service.resetPassword({ token: 'reset-token', newPassword: 'NewPass@123' });

    expect(resetTokens.verify).toHaveBeenCalledWith('reset-token');
    expect(hash).toHaveBeenCalledWith('NewPass@123');
    expect(repo.updatePasswordHash).toHaveBeenCalledWith(expect.anything(), 7, 'new-hash');
    expect(tx.actors).toEqual([7]);
    expect(result.message).toBe('Đặt lại mật khẩu thành công');
  });

  it('throws 400 for an invalid or expired token', async () => {
    const { service, hash, repo } = setupReset(null);
    await expect(
      service.resetPassword({ token: 'bad', newPassword: 'NewPass@123' }),
    ).rejects.toMatchObject({
      statusCode: 400,
      message: 'Link đặt lại mật khẩu không hợp lệ hoặc đã hết hạn',
    });
    expect(hash).not.toHaveBeenCalled();
    expect(repo.updatePasswordHash).not.toHaveBeenCalled();
  });

  it('throws 400 when the user no longer exists', async () => {
    const { service, hash, repo } = setupReset(7, false);
    await expect(
      service.resetPassword({ token: 'reset-token', newPassword: 'NewPass@123' }),
    ).rejects.toMatchObject({
      statusCode: 400,
      message: 'Link đặt lại mật khẩu không hợp lệ hoặc đã hết hạn',
    });
    expect(hash).toHaveBeenCalledOnce();
    expect(repo.updatePasswordHash).toHaveBeenCalledOnce();
  });
});
