import { describe, expect, it, vi } from 'vitest';
import { fakeDb, fakeTxRunner } from '../../../test/helpers/fakes.js';
import { BusinessRuleError, NotFoundError } from '../../shared/errors/index.js';
import type { UserPermissionsRepository } from './user-permissions.repository.js';
import { createUserPermissionsService, effectivePermissions } from './user-permissions.service.js';

const createdAt = '2026-11-19T00:00:00.000Z';
const override = (code: string, effect: 'GRANT' | 'REVOKE') => ({
  userId: 5,
  code,
  name: code,
  module: 'X',
  effect,
  createdBy: 1,
  createdAt,
});

const PERMS = [
  { id: 1, code: 'price.view' },
  { id: 2, code: 'quotation.manage' },
  { id: 3, code: 'rule.manage' },
];

function setup(
  opts: { roleCode?: string; overrides?: ReturnType<typeof override>[]; exists?: boolean } = {},
) {
  const repo = {
    listRolePermissionCodes: vi.fn().mockResolvedValue(['price.view', 'quotation.manage']),
    listOverrides: vi.fn().mockResolvedValue(opts.overrides ?? []),
    listUsersWithOverrides: vi.fn().mockResolvedValue([]),
    findPermissionsByCodes: vi.fn((_db, codes: string[]) =>
      Promise.resolve(PERMS.filter((p) => codes.includes(p.code))),
    ),
    replaceOverrides: vi.fn(),
  } as unknown as UserPermissionsRepository;
  const users = {
    findById: vi.fn().mockResolvedValue(opts.exists === false ? undefined : { id: 5 }),
    listRoles: vi.fn().mockResolvedValue([{ userId: 5, id: 4, code: opts.roleCode ?? 'SALE', name: 'Sale' }]),
  };
  const tx = fakeTxRunner();
  const service = createUserPermissionsService({
    db: fakeDb,
    runInTx: tx.runInTx,
    repo,
    users: users as never,
  });
  return { service, repo, users, tx };
}

describe('effectivePermissions', () => {
  it('adds GRANT and removes REVOKE from role permissions', () => {
    expect(
      effectivePermissions(
        ['price.view', 'quotation.manage'],
        [
          { code: 'rule.manage', effect: 'GRANT' },
          { code: 'quotation.manage', effect: 'REVOKE' },
        ],
      ),
    ).toEqual(['price.view', 'rule.manage']);
  });
});

describe('user-permissions.service', () => {
  it('returns role, override and effective permissions', async () => {
    const { service } = setup({
      overrides: [override('rule.manage', 'GRANT'), override('price.view', 'REVOKE')],
    });
    const res = await service.get(5);
    expect(res.rolePermissions).toEqual(['price.view', 'quotation.manage']);
    expect(res.overrides.map((o) => [o.code, o.effect])).toEqual([
      ['rule.manage', 'GRANT'],
      ['price.view', 'REVOKE'],
    ]);
    expect(res.overrides[0]).not.toHaveProperty('userId');
    expect(res.effectivePermissions).toEqual(['quotation.manage', 'rule.manage']);
  });

  it('404 for unknown user', async () => {
    const { service } = setup({ exists: false });
    await expect(service.get(99)).rejects.toBeInstanceOf(NotFoundError);
    await expect(service.set(1, 99, { overrides: [] })).rejects.toBeInstanceOf(NotFoundError);
  });

  it('replaces overrides in a transaction as the actor, dropping redundant entries', async () => {
    const { service, repo, tx } = setup();
    await service.set(1, 5, {
      overrides: [
        { code: 'rule.manage', effect: 'GRANT' },
        { code: 'quotation.manage', effect: 'REVOKE' },
        { code: 'price.view', effect: 'GRANT' }, // vai trò đã có → thừa
      ],
    });
    expect(tx.actors).toEqual([1]);
    expect(repo.replaceOverrides).toHaveBeenCalledWith(
      expect.anything(),
      5,
      [
        { permissionId: 3, effect: 'GRANT' },
        { permissionId: 2, effect: 'REVOKE' },
      ],
      1,
    );
  });

  it('clears all overrides with an empty list', async () => {
    const { service, repo } = setup();
    await service.set(1, 5, { overrides: [] });
    expect(repo.replaceOverrides).toHaveBeenCalledWith(expect.anything(), 5, [], 1);
  });

  it('rejects unknown, duplicated and user.admin codes', async () => {
    const { service, repo } = setup();
    await expect(
      service.set(1, 5, { overrides: [{ code: 'nope.view', effect: 'GRANT' }] }),
    ).rejects.toBeInstanceOf(BusinessRuleError);
    await expect(
      service.set(1, 5, {
        overrides: [
          { code: 'rule.manage', effect: 'GRANT' },
          { code: 'rule.manage', effect: 'REVOKE' },
        ],
      }),
    ).rejects.toThrow(/một lần/);
    await expect(service.set(1, 5, { overrides: [{ code: 'user.admin', effect: 'GRANT' }] })).rejects.toThrow(
      /vai trò Quản trị/,
    );
    expect(repo.replaceOverrides).not.toHaveBeenCalled();
  });

  it("refuses to change another administrator's permissions", async () => {
    const { service, repo } = setup({ roleCode: 'QUAN_TRI' });
    await expect(service.set(1, 5, { overrides: [] })).rejects.toThrow(/quản trị viên khác/);
    expect(repo.replaceOverrides).not.toHaveBeenCalled();
  });

  it('lists users with overrides together with their roles', async () => {
    const { service, repo, users } = setup({ overrides: [override('rule.manage', 'GRANT')] });
    vi.mocked(repo.listUsersWithOverrides).mockResolvedValue([
      {
        id: 5,
        employeeCode: 'SALE-02',
        firstName: 'Lan',
        middleName: null,
        lastName: 'Nguyễn',
        email: 'a@b.c',
        status: 'ACTIVE',
      },
    ]);
    const list = await service.listUsersWithOverrides();
    expect(users.listRoles).toHaveBeenCalledWith(expect.anything(), [5]);
    expect(list[0]!.roles).toEqual([{ id: 4, code: 'SALE', name: 'Sale' }]);
    expect(list[0]!.overrides.map((o) => o.code)).toEqual(['rule.manage']);
  });
});
