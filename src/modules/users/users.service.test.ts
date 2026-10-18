import { describe, expect, it, vi } from 'vitest';
import { fakeDb, fakeTxRunner } from '../../../test/helpers/fakes.js';
import { BusinessRuleError, NotFoundError } from '../../shared/errors/index.js';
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
    findRoleIdsByCodes: vi.fn().mockResolvedValue([4]),
    findDepartmentIdsByCodes: vi.fn().mockResolvedValue([2]),
    nextEmployeeCode: vi.fn().mockResolvedValue('NV002'),
    insert: vi.fn().mockResolvedValue(5),
    update: vi.fn().mockResolvedValue(true),
    replaceRoles: vi.fn(),
    replaceDepartments: vi.fn(),
    ...overrides,
  } as unknown as UsersRepository;
  const tx = fakeTxRunner();
  const hash = vi.fn().mockResolvedValue('bcrypt-hash');
  const service = createUsersService({ db: fakeDb, runInTx: tx.runInTx, repo, passwords: { hash } });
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
      roleCodes: ['SALE'],
      departmentCodes: ['THI_TRUONG'],
    });
    expect(hash).toHaveBeenCalledWith('secret123');
    expect(repo.findRoleIdsByCodes).toHaveBeenCalledWith(expect.anything(), ['SALE']);
    expect(repo.findDepartmentIdsByCodes).toHaveBeenCalledWith(expect.anything(), ['THI_TRUONG']);
    expect(repo.insert).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ passwordHash: 'bcrypt-hash', employeeCode: 'SALE-02' }),
    );
    expect(repo.replaceRoles).toHaveBeenCalledWith(expect.anything(), 5, [4]);
    expect(repo.replaceDepartments).toHaveBeenCalledWith(expect.anything(), 5, [2]);
    expect(created.roles).toEqual([{ id: 4, code: 'SALE', name: 'Sale' }]);
    expect(tx.actors).toEqual([1]);
  });

  it('auto-generates an employee code when none is provided', async () => {
    const { service, repo, hash } = setup();
    await service.create(1, {
      firstName: 'Lan',
      lastName: 'Nguyễn',
      email: 'a@b.c',
      password: 'secret123',
      roleCodes: [],
      departmentCodes: [],
    });
    expect(repo.nextEmployeeCode).toHaveBeenCalled();
    expect(repo.insert).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ employeeCode: 'NV002', passwordHash: 'bcrypt-hash' }),
    );
    expect(hash).toHaveBeenCalledWith('secret123');
  });

  it('refuses to lock your own account', async () => {
    await expect(setup().service.lock(5, 5)).rejects.toThrow(BusinessRuleError);
  });

  it('updates roles, departments and status from codes', async () => {
    const { service, repo } = setup();
    await service.update(1, 5, {
      roleCodes: ['SALE'],
      departmentCodes: ['THI_TRUONG'],
      status: 'LOCKED',
    });
    expect(repo.findRoleIdsByCodes).toHaveBeenCalledWith(expect.anything(), ['SALE']);
    expect(repo.replaceRoles).toHaveBeenCalledWith(expect.anything(), 5, [4]);
    expect(repo.findDepartmentIdsByCodes).toHaveBeenCalledWith(expect.anything(), ['THI_TRUONG']);
    expect(repo.replaceDepartments).toHaveBeenCalledWith(expect.anything(), 5, [2]);
    expect(repo.update).toHaveBeenCalledWith(expect.anything(), 5, { status: 'LOCKED' });
  });

  it('refuses to lock yourself via update', async () => {
    await expect(setup().service.update(5, 5, { status: 'LOCKED' })).rejects.toThrow(BusinessRuleError);
  });

  it('throws NotFound when locking a missing user', async () => {
    const { service } = setup({ update: vi.fn().mockResolvedValue(false) });
    await expect(service.lock(1, 99)).rejects.toThrow(NotFoundError);
  });
});
