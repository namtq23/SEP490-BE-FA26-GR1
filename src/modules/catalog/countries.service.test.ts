import { describe, expect, it, vi } from 'vitest';
import { fakeDb, fakeTxRunner } from '../../../test/helpers/fakes.js';
import { BusinessRuleError, ConflictError } from '../../shared/errors/index.js';
import type { CountriesRepository } from './countries.repository.js';
import { createCountriesService } from './countries.service.js';

const vn = { id: 1, code: 'VN', name: 'Việt Nam' };

function setup(overrides: Partial<Record<keyof CountriesRepository, unknown>> = {}) {
  const repo = {
    list: vi.fn().mockResolvedValue({ rows: [{ ...vn, supplierCount: 4 }], total: 1 }),
    listCodes: vi.fn().mockResolvedValue(['VN']),
    findById: vi.fn().mockResolvedValue(vn),
    findByCode: vi.fn().mockResolvedValue(undefined),
    insert: vi.fn(async (_db, v: { code: string; name: string }) => ({ id: 7, ...v })),
    update: vi.fn().mockResolvedValue({ ...vn, name: 'VN' }),
    remove: vi.fn(),
    usage: vi.fn().mockResolvedValue({ suppliers: 0, areas: 0, addresses: 0 }),
    ...overrides,
  } as unknown as CountriesRepository;
  const tx = fakeTxRunner();
  return { service: createCountriesService({ db: fakeDb, runInTx: tx.runInTx, repo }), repo, tx };
}

describe('countries.service', () => {
  it('searches the ISO reference list without accents and marks countries already added', async () => {
    const rows = await setup().service.reference({ search: 'viet', limit: 5 });
    expect(rows).toEqual([{ code: 'VN', name: 'Việt Nam', nameEn: 'Vietnam', added: true }]);
  });

  it('matches English names too when listing added countries', async () => {
    const { service, repo } = setup();
    const page = await service.list({ page: 1, pageSize: 20, search: 'Vietnam' });
    expect(repo.list).toHaveBeenCalledWith(expect.anything(), expect.anything(), ['VN']);
    expect(page.data[0]).toMatchObject({ code: 'VN', nameEn: 'Vietnam', supplierCount: 4 });
  });

  it('adds a country by ISO code using the Vietnamese name, inside an audited transaction', async () => {
    const { service, repo, tx } = setup();
    const row = await service.create(9, { code: 'TH' });
    expect(repo.insert).toHaveBeenCalledWith(expect.anything(), { code: 'TH', name: 'Thái Lan' });
    expect(row).toMatchObject({ code: 'TH', nameEn: 'Thailand', supplierCount: 0 });
    expect(tx.actors).toEqual([9]);
  });

  it('rejects codes outside the ISO list and duplicates (field error on code)', async () => {
    await expect(setup().service.create(9, { code: 'XX' })).rejects.toThrow(BusinessRuleError);
    const err = await setup({ findByCode: vi.fn().mockResolvedValue(vn) })
      .service.create(9, { code: 'VN' })
      .catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ConflictError);
    expect((err as ConflictError).details).toEqual([
      { location: 'body', path: 'code', message: 'Việt Nam (VN) đã có trong danh mục' },
    ]);
  });

  it('refuses to delete a country still used by suppliers', async () => {
    const { service, repo } = setup({
      usage: vi.fn().mockResolvedValue({ suppliers: 2, areas: 0, addresses: 0 }),
    });
    await expect(service.remove(9, 1)).rejects.toThrow(ConflictError);
    expect(repo.remove).not.toHaveBeenCalled();
  });
});
