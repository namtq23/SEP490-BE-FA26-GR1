import { describe, expect, it, vi } from 'vitest';
import { fakeDb, fakeTxRunner } from '../../../test/helpers/fakes.js';
import { hotelItem, input as engineInput } from '../../../test/helpers/pricing-engine.js';
import { BusinessRuleError } from '../../shared/errors/index.js';
import type { AdjustmentResult, EngineInput } from './pricing-engine/index.js';
import type { LoadedPricing } from './quotation-pricing-input.js';

vi.mock('../prices/prices.repository.js', () => ({ pricesRepository: { findServicePrice: vi.fn() } }));
vi.mock('./quotation-access.js', () => ({ assertQuotationManager: vi.fn() }));
vi.mock('./quotation-detail.js', () => ({
  requireQuotation: vi.fn().mockResolvedValue({ id: 1 }),
  requireEditableQuotation: vi.fn().mockResolvedValue({ id: 1, status: 'DRAFT', sentAt: null }),
  loadQuotationDetail: vi.fn().mockResolvedValue({ id: 1, reloaded: true }),
}));
vi.mock('./quotation-pricing-context.repository.js', () => ({
  quotationPricingContextRepository: {
    header: vi.fn(),
    setDecision: vi.fn().mockResolvedValue(true),
  },
}));
vi.mock('./quotation-pricing-input.js', () => ({ loadPricing: vi.fn() }));
vi.mock('./quotation-repricing.js', () => ({ repriceQuotation: vi.fn() }));
vi.mock('./quotation-pax-tiers.js', () => ({ quotationPaxTiers: vi.fn().mockResolvedValue([]) }));
vi.mock('./quotation-single-supplement.js', () => ({ singleSupplementState: vi.fn().mockResolvedValue({}) }));
vi.mock('./quotation-source.repository.js', () => ({ quotationSource: vi.fn() }));

import { pricesRepository } from '../prices/prices.repository.js';
import { assertQuotationManager } from './quotation-access.js';
import { requireEditableQuotation, requireQuotation } from './quotation-detail.js';
import { createQuotationPricingService } from './quotation-pricing.service.js';
import { quotationPricingContextRepository as ctxRepo } from './quotation-pricing-context.repository.js';
import { loadPricing } from './quotation-pricing-input.js';
import { repriceQuotation } from './quotation-repricing.js';
import { quotationPaxTiers } from './quotation-pax-tiers.js';
import { singleSupplementState } from './quotation-single-supplement.js';
import { quotationSource } from './quotation-source.repository.js';

function itemRow(over: Record<string, unknown> = {}) {
  return {
    id: 9001,
    itemType: 'SERVICE',
    priceSource: 'REPOSITORY',
    serviceCategory: 'ACCOMMODATION',
    dayNumber: 1,
    supplierId: 30,
    regionId: 1,
    starTierIds: [2],
    quantity: 10,
    occurrenceCount: 2,
    costQuantity: 10,
    saleQuantity: 10,
    supplierFocQuantity: 0,
    focMode: 'AUTO',
    focPaidQuantity: null,
    focFreeQuantity: null,
    singleSupplement: null,
    priceCurrencyCode: 'USD',
    baseCostUnitPrice: '140',
    salePriceMode: 'AUTO',
    unitPrice: '185.15',
    costUnitPrice: '161',
    markupPercent: '15',
    sourceUnitPrice: '140',
    sourceCurrencyCode: 'USD',
    conversionRate: '1',
    costTotalAmount: '1610',
    totalAmount: '1851.5',
    isApplied: true,
    singleRoomCount: 0,
    singleSupplementOverride: null,
    singleSupplementCostTotal: 0,
    singleSupplementTotal: 0,
    included: true,
    ...over,
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
  } as any;
}

function loadedFixture(over: { input?: Partial<EngineInput>; sent?: boolean; stored?: Map<number, AdjustmentResult[]> } = {}): LoadedPricing {
  return {
    header: { currencyCode: 'USD', pricingDate: '2026-10-01' } as never,
    sent: over.sent ?? false,
    stored: over.stored ?? new Map(),
    items: [itemRow()],
    input: engineInput(over.input, [hotelItem()]),
  };
}

function setup() {
  const tx = fakeTxRunner();
  const quotations = {};
  const items = {};
  const service = createQuotationPricingService({
    db: fakeDb,
    runInTx: tx.runInTx,
    quotations: quotations as never,
    items: items as never,
  });
  return { service, tx };
}

const QID = 1;
const ACTOR = 7;

describe('get', () => {
  it('returns the stored pricing state with totals, rules, and no drift when nothing changed', async () => {
    const { service } = setup();
    vi.mocked(loadPricing).mockResolvedValueOnce(loadedFixture());
    const result = await service.get(QID);
    expect(requireQuotation).toHaveBeenCalled();
    expect(result.currencyCode).toBe('USD');
    expect(result.items).toHaveLength(1);
    expect(result.drift).toEqual([]);
    expect(result.totals).toBeDefined();
  });

  it('skips drift detection once the quotation has been sent', async () => {
    const { service } = setup();
    const stored = new Map<number, AdjustmentResult[]>([
      [
        9001,
        [
          {
            ruleId: 99,
            ruleCode: 'QT-0099',
            ruleName: 'Removed rule',
            kind: 'SURCHARGE',
            source: 'GENERAL',
            valueMode: 'PERCENT',
            valueAmount: 15,
            valueCurrency: null,
            focPaidQuantity: null,
            focFreeQuantity: null,
            serviceDates: [],
            hitOccurrences: 1,
            unitDelta: 21,
            totalDelta: 210,
            focQuantity: null,
            isEnabled: true,
            disabledReason: null,
            decidedBy: null,
            decidedAt: null,
          },
        ],
      ],
    ]);
    vi.mocked(loadPricing).mockResolvedValueOnce(loadedFixture({ sent: true, stored }));
    const result = await service.get(QID);
    expect(result.drift).toEqual([]);
  });

  it('fetches the single-supplement state for the quotation', async () => {
    const { service } = setup();
    vi.mocked(loadPricing).mockResolvedValueOnce(loadedFixture());
    await service.get(QID);
    expect(singleSupplementState).toHaveBeenCalled();
  });
});

describe('preview', () => {
  it('rejects overriding an item that does not belong to the quotation', async () => {
    const { service } = setup();
    vi.mocked(loadPricing).mockResolvedValue(loadedFixture());
    await expect(
      service.preview(QID, {
        startDate: undefined,
        payingGuestCount: undefined,
        focGuestCount: undefined,
        marketSegmentId: undefined,
        markupPercent: undefined,
        items: [{ itemId: 999, quantity: 5 }],
        disabledRules: [],
      } as never),
    ).rejects.toThrow(BusinessRuleError);
  });

  it('applies a quantity override and reports changed totals', async () => {
    const { service } = setup();
    vi.mocked(loadPricing).mockResolvedValue(loadedFixture());
    const result = await service.preview(QID, {
      items: [{ itemId: 9001, quantity: 8 }],
      disabledRules: [],
    } as never);
    expect(result.compare).toBeDefined();
    expect(result.totals).toBeDefined();
  });

  it('applies a servicePriceId override by converting its net price to the quotation currency', async () => {
    const { service } = setup();
    vi.mocked(loadPricing).mockResolvedValue(loadedFixture());
    vi.mocked(pricesRepository.findServicePrice).mockResolvedValueOnce({
      netPrice: 150,
      currencyCode: 'USD',
      focPaidQuantity: null,
      focFreeQuantity: null,
    } as never);
    const result = await service.preview(QID, {
      items: [{ itemId: 9001, servicePriceId: 42 }],
      disabledRules: [],
    } as never);
    expect(quotationSource).toHaveBeenCalled();
    expect(result.items).toHaveLength(1);
  });

  it('rejects a servicePriceId override whose currency cannot be converted', async () => {
    const { service } = setup();
    vi.mocked(loadPricing).mockResolvedValue(loadedFixture());
    vi.mocked(pricesRepository.findServicePrice).mockResolvedValueOnce({
      netPrice: 150,
      currencyCode: 'EUR',
      focPaidQuantity: null,
      focFreeQuantity: null,
    } as never);
    await expect(
      service.preview(QID, {
        items: [{ itemId: 9001, servicePriceId: 42 }],
        disabledRules: [],
      } as never),
    ).rejects.toThrow(BusinessRuleError);
  });

  it('applies a disabledRules override across the matching items', async () => {
    const { service } = setup();
    vi.mocked(loadPricing).mockResolvedValue(loadedFixture());
    const result = await service.preview(QID, {
      items: [],
      disabledRules: [{ ruleId: 5, itemIds: [9001] }],
    } as never);
    expect(result.rules).toBeDefined();
  });
});

describe('calendar', () => {
  it('prices each requested start date keeping the same number of nights', async () => {
    const { service } = setup();
    vi.mocked(ctxRepo.header).mockResolvedValueOnce({ startDate: '2026-12-11', endDate: '2026-12-14' } as never);
    vi.mocked(loadPricing).mockResolvedValueOnce(loadedFixture());
    const result = await service.calendar(QID, {
      startDates: ['2026-12-18', '2026-12-11'],
    } as never);
    expect(result.days).toHaveLength(2);
    expect(result.days[0]).toMatchObject({ startDate: '2026-12-18' });
  });
});

describe('paxTiers', () => {
  it('delegates to quotationPaxTiers after checking the quotation exists', async () => {
    const { service } = setup();
    await service.paxTiers(QID);
    expect(requireQuotation).toHaveBeenCalled();
    expect(quotationPaxTiers).toHaveBeenCalled();
  });
});

describe('reprice', () => {
  it('reprices the given items inside a transaction and reloads the detail', async () => {
    const { service } = setup();
    const result = await service.reprice(ACTOR, QID, [1, 2]);
    expect(requireEditableQuotation).toHaveBeenCalled();
    expect(assertQuotationManager).toHaveBeenCalled();
    expect(repriceQuotation).toHaveBeenCalledWith(expect.anything(), QID, [1, 2]);
    expect(result).toEqual({ id: 1, reloaded: true });
  });
});

describe('setItemRule', () => {
  it('reprices the item once the decision is applied', async () => {
    const { service } = setup();
    await service.setItemRule(ACTOR, QID, 10, 5, { enabled: true });
    expect(ctxRepo.setDecision).toHaveBeenCalledWith(expect.anything(), QID, 5, [10], expect.objectContaining({ isEnabled: true }));
    expect(repriceQuotation).toHaveBeenCalledWith(expect.anything(), QID, [10]);
  });

  it('throws when the rule does not apply to that item', async () => {
    const { service } = setup();
    vi.mocked(ctxRepo.setDecision).mockResolvedValueOnce(0);
    await expect(service.setItemRule(ACTOR, QID, 10, 5, { enabled: false, reason: 'test' })).rejects.toThrow(
      BusinessRuleError,
    );
  });
});

describe('setQuotationRule', () => {
  it('applies the decision to every item (itemId null)', async () => {
    const { service } = setup();
    await service.setQuotationRule(ACTOR, QID, 5, { enabled: false, reason: 'off' });
    expect(ctxRepo.setDecision).toHaveBeenCalledWith(expect.anything(), QID, 5, null, expect.objectContaining({ isEnabled: false, disabledReason: 'off' }));
    expect(repriceQuotation).toHaveBeenCalledWith(expect.anything(), QID, undefined);
  });
});
