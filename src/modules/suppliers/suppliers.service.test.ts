import { describe, expect, it, vi } from 'vitest';
import { fakeDb, fakeTxRunner } from '../../../test/helpers/fakes.js';
import { NotFoundError } from '../../shared/errors/index.js';
import type { SuppliersRepository } from './suppliers.repository.js';
import { createSuppliersService } from './suppliers.service.js';

const supplier = { id: 3, code: 'NCC-1', name: 'KS A', serviceCategory: 'ACCOMMODATION', status: 'ACTIVE' };

function setup(overrides: Partial<Record<keyof SuppliersRepository, unknown>> = {}) {
  const repo = {
    findById: vi.fn().mockResolvedValue(supplier),
    list: vi.fn().mockResolvedValue({ rows: [supplier], total: 41 }),
    listContacts: vi.fn().mockResolvedValue([]),
    update: vi.fn().mockResolvedValue({ ...supplier, status: 'INACTIVE' }),
    clearPrimaryContact: vi.fn(),
    insertContact: vi.fn().mockResolvedValue({ id: 1 }),
    ...overrides,
  } as unknown as SuppliersRepository;
  const tx = fakeTxRunner();
  return { service: createSuppliersService({ db: fakeDb, runInTx: tx.runInTx, repo }), repo, tx };
}

describe('suppliers.service', () => {
  it('paginates the list', async () => {
    const page = await setup().service.list({ page: 2, pageSize: 20 });
    expect(page.meta).toEqual({ page: 2, pageSize: 20, total: 41, totalPages: 3 });
  });

  it('throws NotFound for a missing supplier', async () => {
    const { service } = setup({ findById: vi.fn().mockResolvedValue(undefined) });
    await expect(service.get(404)).rejects.toThrow(NotFoundError);
  });

  it('deactivates by setting status INACTIVE inside an audited transaction', async () => {
    const { service, repo, tx } = setup();
    await service.deactivate(9, 3);
    expect(repo.update).toHaveBeenCalledWith(expect.anything(), 3, { status: 'INACTIVE' });
    expect(tx.actors).toEqual([9]);
  });

  it('clears the previous primary contact before adding a new primary one', async () => {
    const { service, repo } = setup();
    await service.addContact(9, 3, { name: 'Hoa', isPrimary: true });
    expect(repo.clearPrimaryContact).toHaveBeenCalledWith(expect.anything(), 3);
    expect(repo.insertContact).toHaveBeenCalledWith(expect.anything(), {
      name: 'Hoa',
      isPrimary: true,
      supplierId: 3,
    });
  });
});
