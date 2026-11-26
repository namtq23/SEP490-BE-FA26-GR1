import { describe, expect, it, vi } from 'vitest';
import { hotelItem, input } from '../../../test/helpers/pricing-engine.js';
import { fakeDb } from '../../../test/helpers/fakes.js';
import { quotationItemsRepository } from './quotation-items.repository.js';
import { loadPricing } from './quotation-pricing-input.js';
import { repriceQuotation } from './quotation-repricing.js';

vi.mock('./quotation-pricing-input.js', () => ({ loadPricing: vi.fn() }));
vi.mock('./quotation-items.repository.js', () => ({ quotationItemsRepository: { updateItem: vi.fn() } }));
vi.mock('./quotation-pricing-context.repository.js', () => ({
  quotationPricingContextRepository: { replaceAdjustments: vi.fn() },
}));

describe('repriceQuotation — phụ thu phòng đơn (E1-06)', () => {
  it('ghi phụ thu NET/bán của dòng khách sạn, đưa số phòng đơn của dòng không phải khách sạn về 0', async () => {
    const hotel = hotelItem({ id: 1, singleRoomCount: 2, singleSupplementPerNight: 20 });
    const dining = hotelItem({ id: 2, serviceCategory: 'DINING', singleRoomCount: 3, singleSupplementPerNight: 20 });
    const base = input({ rules: [] }, [hotel, dining]);
    vi.mocked(loadPricing).mockResolvedValue({
      input: { ...base, quotation: { ...base.quotation, markupPercent: 15 } },
    } as Awaited<ReturnType<typeof loadPricing>>);

    await repriceQuotation(fakeDb, 10);

    const calls = vi.mocked(quotationItemsRepository.updateItem).mock.calls;
    const patchOf = (id: number) => calls.find(([, itemId]) => itemId === id)![2];
    expect(patchOf(1)).toMatchObject({ singleSupplementCost: 20, singleSupplementPrice: 23 });
    expect(patchOf(1)).not.toHaveProperty('singleRoomCount');
    expect(patchOf(2)).toMatchObject({
      singleRoomCount: 0,
      singleSupplementOverride: null,
      singleSupplementCost: 0,
      singleSupplementPrice: 0,
    });
  });

  it('giữ phụ thu nhập tay của dòng khách sạn; xoá phụ thu nhập tay của dòng không phải khách sạn', async () => {
    const hotel = hotelItem({ id: 4, singleSupplementOverride: 50 });
    const dining = hotelItem({ id: 5, serviceCategory: 'DINING', singleSupplementOverride: 50 });
    vi.mocked(quotationItemsRepository.updateItem).mockClear();
    vi.mocked(loadPricing).mockResolvedValue({
      input: input({ rules: [] }, [hotel, dining]),
    } as Awaited<ReturnType<typeof loadPricing>>);
    await repriceQuotation(fakeDb, 10);
    const calls = vi.mocked(quotationItemsRepository.updateItem).mock.calls;
    const patchOf = (id: number) => calls.find(([, itemId]) => itemId === id)![2];
    expect(patchOf(4)).not.toHaveProperty('singleSupplementOverride');
    expect(patchOf(5)).toMatchObject({ singleRoomCount: 0, singleSupplementOverride: null });
  });

  it('dòng OTHER / ADJUSTMENT còn phòng đơn cũng bị xoá phụ thu (không qua engine)', async () => {
    const other = hotelItem({ id: 3, itemType: 'OTHER', singleRoomCount: 2, singleSupplementPerNight: 20 });
    vi.mocked(quotationItemsRepository.updateItem).mockClear();
    vi.mocked(loadPricing).mockResolvedValue({
      input: input({ rules: [] }, [other]),
    } as Awaited<ReturnType<typeof loadPricing>>);
    await repriceQuotation(fakeDb, 10);
    expect(quotationItemsRepository.updateItem).toHaveBeenCalledWith(expect.anything(), 3, {
      singleRoomCount: 0,
      singleSupplementCost: 0,
      singleSupplementPrice: 0,
      singleSupplementOverride: null,
    });
  });
});
