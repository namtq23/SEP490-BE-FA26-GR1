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
});
