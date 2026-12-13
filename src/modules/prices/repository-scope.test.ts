import { describe, expect, it, vi } from 'vitest';
import { repositoryCategories } from './repository-scope.js';
import { createPricesService } from './prices.service.js';
import type { PricesRepository } from './prices.repository.js';
import { fakeDb, fakeTxRunner } from '../../../test/helpers/fakes.js';

describe('price repository department scope', () => {
  it.each([
    [['NHAN_VIEN_GIA'], ['LUU_TRU'], ['ACCOMMODATION']],
    [['QUAN_LY'], ['XE_VISA'], ['TRANSPORT', 'VISA']],
    [['NHAN_VIEN_GIA'], ['NHA_HANG_CANH_DIEM'], ['DINING', 'ATTRACTION']],
    [['NHAN_VIEN_GIA'], [], []],
    [[], ['LUU_TRU'], []],
    [['SALE'], ['LUU_TRU'], null],
    [['QUAN_TRI'], [], null],
    [['TONG_QUAN'], [], null],
    [['TRUONG_BP_SALE'], ['THI_TRUONG'], null],
  ])('roles %j / departments %j => %j', (roles, departments, expected) => {
    expect(repositoryCategories({ roles, departments })).toEqual(expected);
  });
  it('passes authenticated scope independently of a conflicting requested category', async () => {
    const repo = {
      repositoryAccess: vi.fn().mockResolvedValue({ roles: ['NHAN_VIEN_GIA'], departments: ['LUU_TRU'] }),
      searchRepository: vi.fn().mockResolvedValue({ rows: [], total: 0 }),
    } as unknown as PricesRepository;
    const service = createPricesService({ db: fakeDb, runInTx: fakeTxRunner().runInTx, repo });
    const query = { page: 1, pageSize: 20, serviceCategory: 'VISA' as const };
    await service.searchRepository(query, 7);
    expect(repo.repositoryAccess).toHaveBeenCalledWith(fakeDb, 7);
    expect(repo.searchRepository).toHaveBeenCalledWith(fakeDb, query, ['ACCOMMODATION']);
  });
});
