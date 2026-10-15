import { describe, expect, it, vi } from 'vitest';
import { fakeDb, fakeTxRunner } from '../../../test/helpers/fakes.js';
import { ForbiddenError, UnauthorizedError } from '../../shared/errors/index.js';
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
    passwords: { compare: vi.fn().mockResolvedValue(passwordOk) },
    tokens: { sign: () => ({ token: 'jwt', expiresIn: '8h' }) },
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
