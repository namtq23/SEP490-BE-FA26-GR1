import { describe, expect, it, vi } from 'vitest';
import { fakeDb, fakeTxRunner } from '../../../test/helpers/fakes.js';
import {
  BusinessRuleError,
  ConflictError,
  ForbiddenError,
  NotFoundError,
} from '../../shared/errors/index.js';
import type { SuppliersRepository } from './suppliers.repository.js';
import { createSuppliersService } from './suppliers.service.js';

const supplier = { id: 3, code: 'NCC-1', name: 'KS A', serviceCategory: 'ACCOMMODATION', status: 'ACTIVE' };

function setup(overrides: Partial<Record<keyof SuppliersRepository, unknown>> = {}) {
  const repo = {
    findById: vi.fn().mockResolvedValue(supplier),
    findIdByCode: vi.fn().mockResolvedValue(undefined),
    countryExists: vi.fn().mockResolvedValue(true),
    vehicleRegionExists: vi.fn().mockResolvedValue(true),
    areaInCountry: vi.fn().mockResolvedValue(true),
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
  const listExtras = {
    scaleFacets: vi.fn().mockResolvedValue({
      hotels: [{ supplierId: 3, starRating: 5, starTierName: '5★ quốc tế' }],
      seats: [],
      meals: [],
      tickets: [],
      visas: [],
    }),
    contractsOf: vi
      .fn()
      .mockResolvedValue([
        { id: 9, supplierId: 3, contractNumber: 'HD-1', status: 'ACTIVE', daysToExpiry: '120' },
      ]),
    lastActivity: vi
      .fn()
      .mockResolvedValue([{ supplierId: 3, lastActivityAt: new Date('2026-11-01T02:00:00Z') }]),
  };
  return {
    service: createSuppliersService({
      db: fakeDb,
      runInTx: tx.runInTx,
      repo,
      listExtras: listExtras as never,
    }),
    repo,
    tx,
    listExtras,
  };
}

describe('suppliers.service', () => {
  it('paginates the list', async () => {
    const page = await setup().service.list({ page: 2, pageSize: 20 });
    expect(page.meta).toEqual({ page: 2, pageSize: 20, total: 41, totalPages: 3 });
  });

  it('attaches scale, contracts and last activity to each listed supplier', async () => {
    const { service, listExtras } = setup();
    const page = await service.list({ page: 1, pageSize: 20 });
    expect(listExtras.scaleFacets).toHaveBeenCalledWith(fakeDb, [3]);
    expect(page.data[0]).toMatchObject({
      scale: { starRating: 5, starTierName: '5★ quốc tế' },
      contracts: [{ id: 9, contractNumber: 'HD-1', status: 'ACTIVE', daysToExpiry: 120 }],
      lastActivityAt: '2026-11-01T02:00:00.000Z',
    });
  });

  it('skips the extra queries for an empty page', async () => {
    const { service, listExtras } = setup({ list: vi.fn().mockResolvedValue({ rows: [], total: 0 }) });
    await service.list({ page: 1, pageSize: 20 });
    expect(listExtras.scaleFacets).not.toHaveBeenCalled();
    expect(listExtras.contractsOf).not.toHaveBeenCalled();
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

  describe('supplier code uniqueness', () => {
    it('reports availability, ignoring the supplier being edited', async () => {
      const findIdByCode = vi.fn().mockResolvedValue(undefined);
      const { service } = setup({ findIdByCode });
      await expect(service.codeAvailability('NCC-1', 3)).resolves.toEqual({ available: true });
      expect(findIdByCode).toHaveBeenCalledWith(expect.anything(), 'NCC-1', 3);
    });

    it('blocks renaming to a code used by another supplier', async () => {
      const { service, repo } = setup({ findIdByCode: vi.fn().mockResolvedValue({ id: 8 }) });
      await expect(service.update(9, 3, { code: 'NCC-2' })).rejects.toThrow(ConflictError);
      expect(repo.update).not.toHaveBeenCalled();
    });

    it('skips the check when the code is not changed', async () => {
      const findIdByCode = vi.fn();
      const { service } = setup({ findIdByCode });
      await service.update(9, 3, { name: 'KS B' });
      expect(findIdByCode).not.toHaveBeenCalled();
    });
  });

  describe('khu vực (quốc gia)', () => {
    it('rejects an unknown country with a field error on countryId', async () => {
      const { service, repo } = setup({ countryExists: vi.fn().mockResolvedValue(false) });
      const err = await service
        .create(9, { code: 'NCC-1', name: 'KS A', serviceCategory: 'ACCOMMODATION', countryId: 99 })
        .catch((e: unknown) => e);
      expect(err).toBeInstanceOf(BusinessRuleError);
      expect((err as BusinessRuleError).details).toEqual([expect.objectContaining({ path: 'countryId' })]);
      expect(repo.insert).not.toHaveBeenCalled();
    });

    it('returns the updated supplier with its country', async () => {
      const findById = vi.fn().mockResolvedValue({ ...supplier, countryId: 1, countryCode: 'VN' });
      const { service } = setup({ findById });
      await expect(service.update(9, 3, { countryId: 1 })).resolves.toMatchObject({ countryCode: 'VN' });
    });
  });

  describe('vùng miền (NCC vận chuyển)', () => {
    const body = {
      code: 'NCC-XE-1',
      name: 'Xe Hùng',
      serviceCategory: 'TRANSPORT' as const,
      countryId: 1,
      vehicleRegionId: 101,
    };

    it('rejects an unknown vehicle region with a field error on vehicleRegionId', async () => {
      const { service, repo } = setup({ vehicleRegionExists: vi.fn().mockResolvedValue(false) });
      const err = await service.create(9, body).catch((e: unknown) => e);
      expect(err).toBeInstanceOf(BusinessRuleError);
      expect((err as BusinessRuleError).details).toEqual([
        expect.objectContaining({ path: 'vehicleRegionId' }),
      ]);
      expect(repo.insert).not.toHaveBeenCalled();
    });

    it('stores the vehicle region when it exists in the catalog', async () => {
      const { service, repo } = setup();
      await service.create(9, body);
      expect(repo.insert).toHaveBeenCalledWith(expect.anything(), body);
    });
  });

  describe('create (BE-SUP-03)', () => {
    const body = { code: 'NCC-1', name: 'KS A', serviceCategory: 'ACCOMMODATION' as const, countryId: 1 };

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

    it('rejects a duplicate code with a field error on "code" before inserting', async () => {
      const { service, repo } = setup({ findIdByCode: vi.fn().mockResolvedValue({ id: 8 }) });
      const err = await service.create(9, body).catch((e: unknown) => e);
      expect(err).toBeInstanceOf(ConflictError);
      expect((err as ConflictError).details).toEqual([
        { location: 'body', path: 'code', message: 'Mã NCC NCC-1 đã tồn tại' },
      ]);
      expect(repo.insert).not.toHaveBeenCalled();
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

  describe('replaceContacts (BE-SUP-11)', () => {
    const existing = [
      { id: 1, name: 'A', isPrimary: false },
      { id: 2, name: 'B', isPrimary: true },
    ];
    const replaceSetup = () => {
      const calls: string[] = [];
      const track =
        (name: string, value?: unknown) =>
        (..._args: unknown[]) => {
          calls.push(name);
          return Promise.resolve(value);
        };
      const ctx = setup({
        listContacts: vi.fn().mockResolvedValue(existing),
        clearPrimaryContact: vi.fn(track('clearPrimary')),
        deleteContactsExcept: vi.fn(track('delete')),
        updateContact: vi.fn(track('update', {})),
        insertContacts: vi.fn(track('insert', [])),
      });
      return { ...ctx, calls };
    };

    it('keeps A as primary, adds C, deletes B — in the safe order', async () => {
      const { service, repo, calls, tx } = replaceSetup();
      await service.replaceContacts(9, 3, {
        contacts: [
          { id: 1, name: 'A', isPrimary: true },
          { name: 'C', isPrimary: false },
        ],
      });
      expect(calls).toEqual(['clearPrimary', 'delete', 'update', 'insert']);
      expect(repo.deleteContactsExcept).toHaveBeenCalledWith(expect.anything(), 3, [1]);
      expect(repo.updateContact).toHaveBeenCalledWith(expect.anything(), 3, 1, {
        name: 'A',
        position: null,
        phone: null,
        email: null,
        zaloWechat: null,
        isPrimary: true,
      });
      expect(repo.insertContacts).toHaveBeenCalledWith(expect.anything(), [
        expect.objectContaining({ name: 'C', supplierId: 3, isPrimary: false }),
      ]);
      expect(tx.actors).toEqual([9]);
    });

    it('an empty list deletes every contact', async () => {
      const { service, repo } = replaceSetup();
      await service.replaceContacts(9, 3, { contacts: [] });
      expect(repo.deleteContactsExcept).toHaveBeenCalledWith(expect.anything(), 3, []);
      expect(repo.updateContact).not.toHaveBeenCalled();
    });

    it('rejects two primary contacts with 422 and writes nothing', async () => {
      const { service, calls } = replaceSetup();
      await expect(
        service.replaceContacts(9, 3, {
          contacts: [
            { id: 1, name: 'A', isPrimary: true },
            { name: 'C', isPrimary: true },
          ],
        }),
      ).rejects.toMatchObject({ statusCode: 422 });
      expect(calls).toEqual([]);
    });

    it('returns 404 for a contact id that belongs to another supplier', async () => {
      const { service, calls } = replaceSetup();
      await expect(
        service.replaceContacts(9, 3, { contacts: [{ id: 99, name: 'X', isPrimary: false }] }),
      ).rejects.toThrow(NotFoundError);
      expect(calls).toEqual([]);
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
  describe('tỉnh/thành (0018)', () => {
    const body = {
      code: 'NCC-KS-HUE',
      name: 'KS Huế',
      serviceCategory: 'ACCOMMODATION' as const,
      countryId: 1,
    };

    it('stores a province that belongs to the supplier country', async () => {
      const { service, repo } = setup();
      await service.create(9, { ...body, administrativeAreaId: 40 });
      expect(repo.areaInCountry).toHaveBeenCalledWith(expect.anything(), 40, 1);
      expect(repo.insert).toHaveBeenCalledWith(
        expect.anything(),
        expect.objectContaining({ administrativeAreaId: 40 }),
      );
    });

    it('rejects a province from another country on the administrativeAreaId field', async () => {
      const { service, repo } = setup({ areaInCountry: vi.fn().mockResolvedValue(false) });
      await expect(service.create(9, { ...body, administrativeAreaId: 40 })).rejects.toMatchObject({
        statusCode: 422,
        details: [expect.objectContaining({ path: 'administrativeAreaId' })],
      });
      expect(repo.insert).not.toHaveBeenCalled();
    });

    it('clears a province that no longer fits when only the country changes', async () => {
      const { service, repo } = setup({
        findById: vi.fn().mockResolvedValue({ ...supplier, countryId: 1, administrativeAreaId: 40 }),
        areaInCountry: vi.fn().mockResolvedValue(false),
      });
      await service.update(9, 3, { countryId: 3 });
      expect(repo.update).toHaveBeenCalledWith(expect.anything(), 3, {
        countryId: 3,
        administrativeAreaId: null,
      });
    });

    it('keeps the current province on unrelated edits and allows clearing it', async () => {
      const { service, repo } = setup({
        findById: vi.fn().mockResolvedValue({ ...supplier, countryId: 1, administrativeAreaId: 40 }),
      });
      await service.update(9, 3, { name: 'KS Huế mới' });
      expect(repo.update).toHaveBeenLastCalledWith(expect.anything(), 3, {
        name: 'KS Huế mới',
        administrativeAreaId: undefined,
      });
      await service.update(9, 3, { administrativeAreaId: null });
      expect(repo.update).toHaveBeenLastCalledWith(expect.anything(), 3, { administrativeAreaId: null });
    });
  });

  describe('remove', () => {
    const noUsage = { contracts: 0, priceSheets: 0, pricingRules: 0 };

    it('xoá NCC chưa có dữ liệu giá, trong transaction', async () => {
      const { service, repo, tx } = setup({
        usage: vi.fn().mockResolvedValue(noUsage),
        removeEmpty: vi.fn().mockResolvedValue(true),
      });
      await service.remove(7, 3);
      expect(repo.removeEmpty).toHaveBeenCalledWith(expect.anything(), 3);
      expect(tx.actors).toEqual([7]);
    });

    it('chặn khi đã có hợp đồng / bảng giá / quy tắc giá (409)', async () => {
      const { service, repo } = setup({
        usage: vi.fn().mockResolvedValue({ ...noUsage, contracts: 1 }),
        removeEmpty: vi.fn(),
      });
      await expect(service.remove(7, 3)).rejects.toBeInstanceOf(ConflictError);
      expect(repo.removeEmpty).not.toHaveBeenCalled();
    });

    it('dịch vụ đã dùng ở nơi khác (khoá ngoại 23503) → 409', async () => {
      const { service } = setup({
        usage: vi.fn().mockResolvedValue(noUsage),
        removeEmpty: vi.fn().mockRejectedValue(Object.assign(new Error('fk'), { code: '23503' })),
      });
      await expect(service.remove(7, 3)).rejects.toBeInstanceOf(ConflictError);
    });

    it('NCC ngoài bộ phận → chặn trước khi ghi', async () => {
      const repo = { findById: vi.fn().mockResolvedValue(supplier), usage: vi.fn(), removeEmpty: vi.fn() };
      const service = createSuppliersService({
        db: fakeDb,
        runInTx: fakeTxRunner().runInTx,
        repo: repo as unknown as SuppliersRepository,
        assertScope: vi.fn().mockRejectedValue(new ForbiddenError('ngoài bộ phận')),
      });
      await expect(service.remove(7, 3)).rejects.toBeInstanceOf(ForbiddenError);
      expect(repo.removeEmpty).not.toHaveBeenCalled();
    });

    it('không tìm thấy NCC → 404', async () => {
      const { service } = setup({ findById: vi.fn().mockResolvedValue(undefined) });
      await expect(service.remove(7, 99)).rejects.toBeInstanceOf(NotFoundError);
    });
  });

  it('ngừng dùng NCC ngoài bộ phận → chặn trước khi ghi', async () => {
    const repo = { findById: vi.fn().mockResolvedValue(supplier), update: vi.fn() };
    const service = createSuppliersService({
      db: fakeDb,
      runInTx: fakeTxRunner().runInTx,
      repo: repo as unknown as SuppliersRepository,
      assertScope: vi.fn().mockRejectedValue(new ForbiddenError('ngoài bộ phận')),
    });
    await expect(service.deactivate(7, 3)).rejects.toBeInstanceOf(ForbiddenError);
    await expect(service.activate(7, 3)).rejects.toBeInstanceOf(ForbiddenError);
    expect(repo.update).not.toHaveBeenCalled();
  });
});
