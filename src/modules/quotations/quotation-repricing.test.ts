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
    expect(patchOf(2)).toMatchObject({ singleRoomCount: 0, singleSupplementCost: 0, singleSupplementPrice: 0 });
  });
});
