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
    insert: vi.fn().mockResolvedValue(supplier),
    insertContacts: vi.fn(async (_db, values: { isPrimary: boolean }[]) =>
      values.map((v, i) => ({ ...v, id: 10 + i })),
    ),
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

  describe('create (BE-SUP-03)', () => {
    const body = { code: 'NCC-1', name: 'KS A', serviceCategory: 'ACCOMMODATION' as const };

    it('creates the supplier and its contacts in one audited transaction, primary first', async () => {
      const { service, repo, tx } = setup();
      const res = await service.create(9, {
        ...body,
        contacts: [
          { name: 'B', isPrimary: false },
          { name: 'A', isPrimary: true },
        ],
      });
      expect(repo.insert).toHaveBeenCalledWith(expect.anything(), body);
      expect(repo.insertContacts).toHaveBeenCalledWith(expect.anything(), [
        { name: 'B', isPrimary: false, supplierId: 3 },
        { name: 'A', isPrimary: true, supplierId: 3 },
      ]);
      expect(res.contacts.map((c) => c.name)).toEqual(['A', 'B']);
      expect(tx.actors).toEqual([9]);
    });

    it('returns an empty contact list when none are sent', async () => {
      const res = await setup().service.create(9, body);
      expect(res).toMatchObject({ id: 3, contacts: [] });
    });

    it('rejects more than one primary contact with 422 before touching the DB', async () => {
      const { service, repo, tx } = setup();
      const contacts = [
        { name: 'A', isPrimary: true },
        { name: 'B', isPrimary: true },
      ];
      await expect(service.create(9, { ...body, contacts })).rejects.toMatchObject({
        statusCode: 422,
        code: 'BUSINESS_RULE',
      });
      expect(repo.insert).not.toHaveBeenCalled();
      expect(tx.actors).toEqual([]);
    });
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
