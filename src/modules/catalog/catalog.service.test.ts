import { describe, expect, it, vi } from 'vitest';
import { fakeDb, fakeTxRunner } from '../../../test/helpers/fakes.js';
import { BusinessRuleError } from '../../shared/errors/index.js';
import type { CatalogRepository } from './catalog.repository.js';
import { createCatalogService } from './catalog.service.js';

function setup() {
  const repo = {
    findPermissionsByCodes: vi.fn().mockResolvedValue([{ id: 1, code: 'price.view' }]),
    insertRole: vi.fn().mockResolvedValue({ id: 9, code: 'KE_TOAN', name: 'Kế toán' }),
    replaceRolePermissions: vi.fn(),
    findRole: vi.fn().mockResolvedValue({ id: 9, code: 'KE_TOAN', name: 'Kế toán' }),
    listRolePermissionCodes: vi.fn().mockResolvedValue([{ roleId: 9, code: 'price.view' }]),
  } as unknown as CatalogRepository;
  return { service: createCatalogService({ db: fakeDb, runInTx: fakeTxRunner().runInTx, repo }), repo };
}

describe('catalog.service roles', () => {
  it('creates a role with its permissions', async () => {
    const { service, repo } = setup();
    const role = await service.createRole(1, {
      code: 'KE_TOAN',
      name: 'Kế toán',
      permissionCodes: ['price.view'],
    });
    expect(repo.replaceRolePermissions).toHaveBeenCalledWith(expect.anything(), 9, [1]);
    expect(role.permissions).toEqual(['price.view']);
  });

  it('rejects unknown permission codes', async () => {
    const { service, repo } = setup();
    await expect(
      service.createRole(1, { code: 'X', name: 'X', permissionCodes: ['price.view', 'nope.code'] }),
    ).rejects.toThrow(BusinessRuleError);
    expect(repo.insertRole).not.toHaveBeenCalled();
  });

  it('replaces the permission set of a role', async () => {
    const { service, repo } = setup();
    await service.setRolePermissions(1, 9, ['price.view']);
    expect(repo.replaceRolePermissions).toHaveBeenCalledWith(expect.anything(), 9, [1]);
  });

  it('refuses to change the permission set of the admin role', async () => {
    const { service, repo } = setup();
    vi.mocked(repo.findRole).mockResolvedValue({ id: 5, code: 'QUAN_TRI', name: 'Quản trị' });
    await expect(service.setRolePermissions(1, 5, ['user.admin', 'catalog.view'])).rejects.toThrow(
      BusinessRuleError,
    );
    expect(repo.replaceRolePermissions).not.toHaveBeenCalled();
  });

  it('refuses to grant user.admin to a non-admin role', async () => {
    const { service, repo } = setup();
    await expect(service.setRolePermissions(1, 9, ['price.view', 'user.admin'])).rejects.toThrow(
      BusinessRuleError,
    );
    await expect(
      service.createRole(1, { code: 'X', name: 'X', permissionCodes: ['user.admin'] }),
    ).rejects.toThrow(BusinessRuleError);
    expect(repo.replaceRolePermissions).not.toHaveBeenCalled();
  });
});
