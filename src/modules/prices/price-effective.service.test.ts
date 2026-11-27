import { describe, expect, it, vi, beforeEach } from 'vitest';
import { fakeDb } from '../../../test/helpers/fakes.js';

vi.mock('./prices.repository.js', () => ({
  pricesRepository: { repositoryAccess: vi.fn() },
}));
vi.mock('./price-effective.repository.js', () => ({
  priceEffectiveRepository: { findForPricing: vi.fn() },
}));
vi.mock('../quotations/quotation-pricing-context.repository.js', () => ({
  quotationPricingContextRepository: {
    candidateRuleIds: vi.fn(),
    seasons: vi.fn(),
    eventRanges: vi.fn(),
    segment: vi.fn(),
  },
}));
vi.mock('../pricing-rules/pricing-rules.repository.js', () => ({
  pricingRulesRepository: { findRulesByIds: vi.fn(), listConditions: vi.fn() },
}));

import { createPriceEffectiveService } from './price-effective.service.js';
import { pricesRepository } from './prices.repository.js';
import { priceEffectiveRepository as repo } from './price-effective.repository.js';
import { quotationPricingContextRepository as ctxRepo } from '../quotations/quotation-pricing-context.repository.js';
import { pricingRulesRepository } from '../pricing-rules/pricing-rules.repository.js';

function setupMocksForNoRules() {
  (ctxRepo.candidateRuleIds as ReturnType<typeof vi.fn>).mockResolvedValue([]);
  (ctxRepo.seasons as ReturnType<typeof vi.fn>).mockResolvedValue([]);
  (ctxRepo.eventRanges as ReturnType<typeof vi.fn>).mockResolvedValue([]);
  (ctxRepo.segment as ReturnType<typeof vi.fn>).mockResolvedValue(undefined);
  (pricingRulesRepository.findRulesByIds as ReturnType<typeof vi.fn>).mockResolvedValue([]);
  (pricingRulesRepository.listConditions as ReturnType<typeof vi.fn>).mockResolvedValue([]);
}

describe('price-effective service', () => {
  beforeEach(() => vi.clearAllMocks());

  it('computes the effective unit price for a repository price with no adjustments applying', async () => {
    (pricesRepository.repositoryAccess as ReturnType<typeof vi.fn>).mockResolvedValue({ roles: ['SALE'], departments: [] });
    (repo.findForPricing as ReturnType<typeof vi.fn>).mockResolvedValue([
      {
        id: 1,
        serviceCategory: 'DINING',
        currencyCode: 'USD',
        netPrice: '100',
        supplierId: 5,
        starTierIds: null,
        regionId: null,
        focPaidQuantity: null,
        focFreeQuantity: null,
      },
    ]);
    setupMocksForNoRules();
    const service = createPriceEffectiveService({ db: fakeDb });
    const result = await service.effective(1, {
      priceIds: [1],
      startDate: '2027-01-25',
      nights: 2,
      payingGuestCount: 10,
    } as never);
    expect(result.missingPriceIds).toEqual([]);
    expect(result.items).toHaveLength(1);
    expect(result.items[0]).toMatchObject({ priceId: 1, netPrice: 100, effectiveUnitPrice: 100 });
    expect(repo.findForPricing).toHaveBeenCalledWith(fakeDb, [1], null);
  });

  it('restricts repository access to the categories the actor is scoped to', async () => {
    (pricesRepository.repositoryAccess as ReturnType<typeof vi.fn>).mockResolvedValue({
      roles: ['NHAN_VIEN_GIA'],
      departments: ['LUU_TRU'],
    });
    (repo.findForPricing as ReturnType<typeof vi.fn>).mockResolvedValue([]);
    setupMocksForNoRules();
    const service = createPriceEffectiveService({ db: fakeDb });
    await service.effective(1, {
      priceIds: [1, 2],
      startDate: '2027-01-25',
      nights: 1,
      payingGuestCount: 5,
    } as never);
    expect(repo.findForPricing).toHaveBeenCalledWith(fakeDb, [1, 2], ['ACCOMMODATION']);
  });

  it('deduplicates price ids and reports ids that could not be priced as missing', async () => {
    (pricesRepository.repositoryAccess as ReturnType<typeof vi.fn>).mockResolvedValue({ roles: ['SALE'], departments: [] });
    (repo.findForPricing as ReturnType<typeof vi.fn>).mockResolvedValue([
      {
        id: 1,
        serviceCategory: 'DINING',
        currencyCode: 'USD',
        netPrice: '50',
        supplierId: 5,
        starTierIds: null,
        regionId: null,
        focPaidQuantity: null,
        focFreeQuantity: null,
      },
    ]);
    setupMocksForNoRules();
    const service = createPriceEffectiveService({ db: fakeDb });
    const result = await service.effective(1, {
      priceIds: [1, 1, 2],
      startDate: '2027-01-25',
      nights: 1,
      payingGuestCount: 5,
    } as never);
    expect(repo.findForPricing).toHaveBeenCalledWith(fakeDb, [1, 2], null);
    expect(result.missingPriceIds).toEqual([2]);
    expect(result.items.map((i) => i.priceId)).toEqual([1]);
  });

  it('drops rows whose current net price is null before pricing', async () => {
    (pricesRepository.repositoryAccess as ReturnType<typeof vi.fn>).mockResolvedValue({ roles: ['SALE'], departments: [] });
    (repo.findForPricing as ReturnType<typeof vi.fn>).mockResolvedValue([
      {
        id: 1,
        serviceCategory: 'DINING',
        currencyCode: 'USD',
        netPrice: null,
        supplierId: 5,
        starTierIds: null,
        regionId: null,
        focPaidQuantity: null,
        focFreeQuantity: null,
      },
    ]);
    setupMocksForNoRules();
    const service = createPriceEffectiveService({ db: fakeDb });
    const result = await service.effective(1, {
      priceIds: [1],
      startDate: '2027-01-25',
      nights: 1,
      payingGuestCount: 5,
    } as never);
    expect(result.items).toEqual([]);
    expect(result.missingPriceIds).toEqual([1]);
  });
});
