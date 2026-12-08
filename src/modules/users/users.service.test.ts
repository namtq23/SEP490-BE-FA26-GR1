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

function setup(
  overrides: Partial<Record<keyof UsersRepository, unknown>> = {},
  ownedPartnerCount = vi.fn().mockResolvedValue(0),
) {
  const repo = {
    findById: vi.fn().mockResolvedValue(row),
    listRoles: vi.fn().mockResolvedValue([{ userId: 5, id: 4, code: 'SALE', name: 'Sale' }]),
    listDepartments: vi.fn().mockResolvedValue([]),
    insert: vi.fn().mockResolvedValue(5),
    nextEmployeeCode: vi.fn().mockResolvedValue('BBK-0016'),
    update: vi.fn().mockResolvedValue(true),
    delete: vi.fn().mockResolvedValue(true),
    hasActivity: vi.fn().mockResolvedValue(false),
    replaceRoles: vi.fn(),
    replaceDepartments: vi.fn(),
    rolesWithPermission: vi.fn().mockResolvedValue([]),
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
    ownedPartnerCount,
  });
  return { service, repo, tx, hash, ownedPartnerCount };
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
      expect.objectContaining({ employeeCode: 'BBK-0016' }),
    );
  });

  it('refuses to lock or deactivate your own account', async () => {
    await expect(setup().service.lock(5, 5)).rejects.toThrow(BusinessRuleError);
    await expect(setup().service.deactivate(5, 5)).rejects.toThrow(BusinessRuleError);
  });

  it('deactivates another user as INACTIVE (not LOCKED)', async () => {
    const update = vi.fn().mockResolvedValue(true);
    const { service } = setup({ update });
    await service.deactivate(1, 7);
    expect(update).toHaveBeenCalledWith(expect.anything(), 7, { status: 'INACTIVE' });
  });

  it('throws NotFound when locking a missing user', async () => {
    const { service } = setup({ update: vi.fn().mockResolvedValue(false) });
    await expect(service.lock(1, 99)).rejects.toThrow(NotFoundError);
  });

  it('refuses to delete your own account', async () => {
    await expect(setup().service.remove(5, 5)).rejects.toThrow(BusinessRuleError);
  });

  it('refuses to delete a user who has activity history, suggesting deactivation', async () => {
    const remove = vi.fn();
    const { service } = setup({ hasActivity: vi.fn().mockResolvedValue(true), delete: remove });
    await expect(service.remove(1, 7)).rejects.toThrow(/Ngưng hoạt động/);
    expect(remove).not.toHaveBeenCalled();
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

  it('refuses to deactivate a sale who still owns partners (0056), the account stays as is', async () => {
    const { service, repo } = setup({}, vi.fn().mockResolvedValue(3));
    await expect(service.deactivate(1, 7)).rejects.toThrow(/còn 3 mã khách/);
    expect(repo.update).not.toHaveBeenCalled();
    await expect(service.lock(1, 7)).resolves.toBeDefined(); // khoá tạm vẫn được
  });

  it('refuses to drop the Sale role while the user still owns partners', async () => {
    const owned = setup({}, vi.fn().mockResolvedValue(1));
    await expect(owned.service.setRoles(1, 5, [9])).rejects.toThrow(/bỏ vai trò Sale/);
    expect(owned.repo.replaceRoles).not.toHaveBeenCalled();
    await owned.service.setRoles(1, 5, [4, 9]); // giữ Sale: không kiểm tra
    const free = setup();
    await free.service.setRoles(1, 5, [9]);
    expect(free.repo.replaceRoles).toHaveBeenCalledWith(expect.anything(), 5, [9]);
  });

  it('refuses to change the roles of another admin', async () => {
    const { service, repo } = setup({
      listRoles: vi.fn().mockResolvedValue([{ userId: 5, id: 5, code: 'QUAN_TRI', name: 'Quản trị' }]),
    });
    await expect(service.setRoles(1, 5, [4])).rejects.toThrow(BusinessRuleError);
    expect(repo.replaceRoles).not.toHaveBeenCalled();
  });

  it('changes roles of a non-admin user', async () => {
    const { service, repo } = setup();
    await service.setRoles(1, 5, [4, 4]);
    expect(repo.replaceRoles).toHaveBeenCalledWith(expect.anything(), 5, [4]);
  });

  it('refuses to grant an admin role to another user', async () => {
    const { service, repo } = setup({ rolesWithPermission: vi.fn().mockResolvedValue([5]) });
    await expect(service.setRoles(1, 5, [4, 5])).rejects.toThrow(BusinessRuleError);
    expect(repo.rolesWithPermission).toHaveBeenCalledWith(expect.anything(), [5], 'user.admin');
    expect(repo.replaceRoles).not.toHaveBeenCalled();
  });

  it('refuses to create a user with an admin role', async () => {
    const { service, repo } = setup({ rolesWithPermission: vi.fn().mockResolvedValue([5]) });
    await expect(
      service.create(1, { firstName: 'A', lastName: 'B', email: 'a@b.c', roleIds: [5], departmentIds: [] }),
    ).rejects.toThrow(BusinessRuleError);
    expect(repo.insert).not.toHaveBeenCalled();
  });
});
