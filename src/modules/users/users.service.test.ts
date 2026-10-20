import { describe, expect, it, vi } from 'vitest';
import { fakeDb, fakeTxRunner } from '../../../test/helpers/fakes.js';
import { BusinessRuleError, NotFoundError } from '../../shared/errors/index.js';
import type { Logger } from 'pino';
import type { Mailer } from '../../shared/mailer.js';
import type { UsersRepository } from './users.repository.js';
import { createUsersService } from './users.service.js';

const row = {
  id: 5,
  employeeCode: 'SALE-02',
  firstName: 'Lan',
  middleName: null,
  lastName: 'Nguyễn',
  email: 'a@b.c',
};

function setup(overrides: Partial<Record<keyof UsersRepository, unknown>> = {}) {
  const repo = {
    findById: vi.fn().mockResolvedValue(row),
    listRoles: vi.fn().mockResolvedValue([{ userId: 5, id: 4, code: 'SALE', name: 'Sale' }]),
    listDepartments: vi.fn().mockResolvedValue([]),
    insert: vi.fn().mockResolvedValue(5),
    nextEmployeeCode: vi.fn().mockResolvedValue('NV016'),
    update: vi.fn().mockResolvedValue(true),
    delete: vi.fn().mockResolvedValue(true),
    replaceRoles: vi.fn(),
    replaceDepartments: vi.fn(),
    ...overrides,
  } as unknown as UsersRepository;
  const tx = fakeTxRunner();
  const hash = vi.fn().mockResolvedValue('bcrypt-hash');
  const logger = { error: vi.fn(), warn: vi.fn() } as unknown as Logger;
  const mailer = { send: vi.fn().mockResolvedValue(true) } satisfies Mailer;
  const service = createUsersService({
    db: fakeDb,
    runInTx: tx.runInTx,
    repo,
    passwords: { hash },
    logger,
    mailer,
    frontendUrl: 'http://localhost:5173',
  });
  return { service, repo, tx, hash };
}

describe('users.service', () => {
  it('creates a user with a hashed password, roles and departments in one transaction', async () => {
    const { service, repo, tx, hash } = setup();
    const created = await service.create(1, {
      employeeCode: 'SALE-02',
      firstName: 'Lan',
      lastName: 'Nguyễn',
      email: 'a@b.c',
      password: 'secret123',
      roleIds: [4],
      departmentIds: [2],
    });
    expect(hash).toHaveBeenCalledWith('secret123');
    expect(repo.insert).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ passwordHash: 'bcrypt-hash' }),
    );
    expect(repo.replaceRoles).toHaveBeenCalledWith(expect.anything(), 5, [4]);
    expect(created.roles).toEqual([{ id: 4, code: 'SALE', name: 'Sale' }]);
    expect(tx.actors).toEqual([1]);
  });

  it('auto-generates an employee code when omitted', async () => {
    const { service, repo } = setup();
    await service.create(1, {
      firstName: 'Lan',
      lastName: 'Nguyễn',
      email: 'a@b.c',
      roleIds: [],
      departmentIds: [],
    });
    expect(repo.insert).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ employeeCode: 'NV016' }),
    );
  });

  it('refuses to lock your own account', async () => {
    await expect(setup().service.lock(5, 5)).rejects.toThrow(BusinessRuleError);
  });

  it('throws NotFound when locking a missing user', async () => {
    const { service } = setup({ update: vi.fn().mockResolvedValue(false) });
    await expect(service.lock(1, 99)).rejects.toThrow(NotFoundError);
  });

  it('refuses to delete your own account', async () => {
    await expect(setup().service.remove(5, 5)).rejects.toThrow(BusinessRuleError);
  });

  it('throws NotFound when deleting a missing user', async () => {
    const { service } = setup({ delete: vi.fn().mockResolvedValue(false) });
    await expect(service.remove(1, 99)).rejects.toThrow(NotFoundError);
  });

  it('deletes a user in a transaction', async () => {
    const { service, repo, tx } = setup();
    await service.remove(1, 5);
    expect(repo.delete).toHaveBeenCalledWith(expect.anything(), 5);
    expect(tx.actors).toEqual([1]);
  });
});
