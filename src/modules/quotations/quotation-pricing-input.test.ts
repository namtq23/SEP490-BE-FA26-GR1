import { describe, expect, it, vi } from 'vitest';
import { fakeDb } from '../../../test/helpers/fakes.js';
import { NotFoundError } from '../../shared/errors/index.js';

vi.mock('./quotation-pricing-context.repository.js', () => ({
  quotationPricingContextRepository: {
    header: vi.fn(),
    items: vi.fn().mockResolvedValue([]),
    candidateRuleIds: vi.fn().mockResolvedValue([]),
    seasons: vi.fn().mockResolvedValue([]),
    eventRanges: vi.fn().mockResolvedValue([]),
    segment: vi.fn().mockResolvedValue(null),
    marginFloorPct: vi.fn().mockResolvedValue(null),
    adjustments: vi.fn().mockResolvedValue([]),
  },
}));
vi.mock('../pricing-rules/pricing-rules.repository.js', () => ({
  pricingRulesRepository: { findRulesByIds: vi.fn().mockResolvedValue([]), listConditions: vi.fn().mockResolvedValue([]) },
}));
vi.mock('../pricing-rules/pricing-rules.service.js', () => ({ toRuleDto: vi.fn((r) => r) }));

import { quotationPricingContextRepository as ctxRepo } from './quotation-pricing-context.repository.js';
import { loadPricing, singleSupplementPerNight, toAdjustment, toEngineItem } from './quotation-pricing-input.js';

function adjustmentRow(over: Record<string, unknown> = {}) {
  return {
    quotationItemId: 1,
    pricingRuleId: 9,
    ruleCode: 'QT-0009',
    ruleName: 'Phụ thu',
    kind: 'SURCHARGE',
    source: 'GENERAL',
    valueMode: 'PERCENT',
    valueAmount: '15',
    valueCurrency: null,
    focPaidQuantity: null,
    focFreeQuantity: null,
    serviceDates: ['2026-12-12'],
    hitOccurrences: '1',
    unitDelta: '21',
    totalDelta: '210',
    focQuantity: null,
    isEnabled: true,
    disabledReason: null,
    decidedBy: null,
    decidedAt: null,
    ...over,
  };
}

function itemRow(over: Record<string, unknown> = {}) {
  return {
    id: 1,
    itemType: 'SERVICE',
    priceSource: 'REPOSITORY',
    serviceCategory: 'ACCOMMODATION',
    dayNumber: 1,
    supplierId: 30,
    regionId: 1,
    starTierIds: ['2'],
    quantity: '10',
    occurrenceCount: '2',
    costQuantity: '10',
    saleQuantity: '10',
    supplierFocQuantity: '0',
    focMode: 'AUTO',
    focPaidQuantity: null,
    focFreeQuantity: null,
    singleSupplement: null,
    priceCurrencyCode: 'USD',
    sourceCurrencyCode: 'USD',
    conversionRate: '1',
    baseCostUnitPrice: '140',
    salePriceMode: 'AUTO',
    unitPrice: '185.15',
    included: true,
    singleRoomCount: '0',
    singleSupplementOverride: null,
    ...over,
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
  } as any;
}

describe('toAdjustment', () => {
  it('converts numeric-string columns and ISO-stringifies decidedAt', () => {
    const a = toAdjustment(adjustmentRow({ decidedAt: new Date('2026-01-02T00:00:00Z') }) as never);
    expect(a).toMatchObject({ ruleId: 9, valueAmount: 15, hitOccurrences: 1, unitDelta: 21, totalDelta: 210 });
    expect(a.decidedAt).toBe('2026-01-02T00:00:00.000Z');
  });

  it('keeps null numeric fields null instead of coercing to 0', () => {
    const a = toAdjustment(adjustmentRow({ valueAmount: null, unitDelta: null, totalDelta: null, focQuantity: null }) as never);
    expect(a.valueAmount).toBeNull();
    expect(a.unitDelta).toBeNull();
    expect(a.totalDelta).toBeNull();
    expect(a.focQuantity).toBeNull();
  });

  it('decidedAt stays null when the row has no date', () => {
    expect(toAdjustment(adjustmentRow({ decidedAt: null }) as never).decidedAt).toBeNull();
  });
});

describe('singleSupplementPerNight', () => {
  it('returns null when the price has no single supplement', () => {
    expect(singleSupplementPerNight(itemRow({ singleSupplement: null }), 'USD')).toBeNull();
  });

  it('returns the raw amount when price currency matches the quotation currency', () => {
    const row = itemRow({ singleSupplement: '20', priceCurrencyCode: 'USD' });
    expect(singleSupplementPerNight(row, 'USD')).toBe(20);
  });

  it('converts using the stored conversion rate when price currency matches the source currency', () => {
    const row = itemRow({
      singleSupplement: '20',
      priceCurrencyCode: 'VND',
      sourceCurrencyCode: 'VND',
      conversionRate: '0.00004',
    });
    expect(singleSupplementPerNight(row, 'USD')).toBeCloseTo(20 * 0.00004, 10);
  });

  it('returns null when price currency differs from both quotation and source currency', () => {
    const row = itemRow({
      singleSupplement: '20',
      priceCurrencyCode: 'EUR',
      sourceCurrencyCode: 'VND',
      conversionRate: '0.00004',
    });
    expect(singleSupplementPerNight(row, 'USD')).toBeNull();
  });

  it('returns null when conversionRate is missing even if currencies would otherwise match', () => {
    const row = itemRow({
      singleSupplement: '20',
      priceCurrencyCode: 'VND',
      sourceCurrencyCode: 'VND',
      conversionRate: null,
    });
    expect(singleSupplementPerNight(row, 'USD')).toBeNull();
  });
});

describe('toEngineItem', () => {
  it('maps numeric-string columns, FOC policy, and single-supplement fields', () => {
    const row = itemRow({ focPaidQuantity: 1, focFreeQuantity: 7, singleRoomCount: '2' });
    const engineItem = toEngineItem(row, new Map(), 'USD');
    expect(engineItem).toMatchObject({
      id: 1,
      quantity: 10,
      occurrenceCount: 2,
      starTierIds: [2],
      priceFocPolicy: { paid: 1, free: 7 },
      singleRoomCount: 2,
    });
  });

  it('priceFocPolicy is null when FOC paid/free quantities are not both set', () => {
    const row = itemRow({ focPaidQuantity: null, focFreeQuantity: 7 });
    expect(toEngineItem(row, new Map(), 'USD').priceFocPolicy).toBeNull();
  });

  it('singleSupplementOverride stays null when unset, else coerces to a number', () => {
    expect(toEngineItem(itemRow({ singleSupplementOverride: null }), new Map(), 'USD').singleSupplementOverride).toBeNull();
    expect(
      toEngineItem(itemRow({ singleSupplementOverride: '50' }), new Map(), 'USD').singleSupplementOverride,
    ).toBe(50);
  });

  it('defaults dayNumber/supplierId to null and regionId coerces via Number()', () => {
    const row = itemRow({ dayNumber: null, supplierId: null, regionId: '3' });
    const engineItem = toEngineItem(row, new Map(), 'USD');
    expect(engineItem.dayNumber).toBeNull();
    expect(engineItem.supplierId).toBeNull();
    expect(engineItem.regionId).toBe(3);
  });

  it('carries the decisions map through unchanged', () => {
    const decisions = new Map([[9, { isEnabled: true, disabledReason: null, decidedBy: null, decidedAt: null }]]);
    expect(toEngineItem(itemRow(), decisions, 'USD').decisions).toBe(decisions);
  });
});

describe('loadPricing', () => {
  it('throws NotFoundError when the quotation header does not exist', async () => {
    vi.mocked(ctxRepo.header).mockResolvedValueOnce(undefined);
    await expect(loadPricing(fakeDb, 999)).rejects.toThrow(NotFoundError);
  });

  it('builds EngineInput from the header, groups stored adjustments by item, and marks sent from sentAt', async () => {
    vi.mocked(ctxRepo.header).mockResolvedValueOnce({
      id: 10,
      startDate: '2026-12-11',
      endDate: '2026-12-14',
      pricingDate: '2026-10-01',
      payingGuestCount: 20,
      focGuestCount: 1,
      marketSegmentId: 1,
      currencyCode: 'USD',
      exchangeRateBaseCurrency: 'VND',
      exchangeRate: '25000',
      markupPercent: '12',
      supplierFocToCustomer: false,
      singleRoomSupplement: null,
      sentAt: new Date('2026-11-01T00:00:00Z'),
    } as never);
    vi.mocked(ctxRepo.items).mockResolvedValueOnce([itemRow({ id: 1 }), itemRow({ id: 2 })] as never);
    vi.mocked(ctxRepo.adjustments).mockResolvedValueOnce([
      adjustmentRow({ quotationItemId: 1, pricingRuleId: 9 }),
      adjustmentRow({ quotationItemId: 1, pricingRuleId: 11 }),
    ] as never);

    const loaded = await loadPricing(fakeDb, 10);

    expect(loaded.sent).toBe(true);
    expect(loaded.stored.get(1)).toHaveLength(2);
    expect(loaded.stored.get(2)).toBeUndefined();
    expect(loaded.input.items).toHaveLength(2);
    expect(loaded.input.items[0]!.decisions.has(9)).toBe(true);
    expect(loaded.input.items[1]!.decisions.size).toBe(0);
    expect(loaded.input.quotation).toMatchObject({
      currencyCode: 'USD',
      exchangeRate: 25000,
      markupPercent: 12,
    });
  });

  it('sent is false when the header has no sentAt', async () => {
    vi.mocked(ctxRepo.header).mockResolvedValueOnce({
      id: 10,
      startDate: '2026-12-11',
      endDate: '2026-12-14',
      pricingDate: '2026-10-01',
      payingGuestCount: 20,
      focGuestCount: 1,
      marketSegmentId: 1,
      currencyCode: 'USD',
      exchangeRateBaseCurrency: 'VND',
      exchangeRate: '25000',
      markupPercent: null,
      supplierFocToCustomer: false,
      singleRoomSupplement: null,
      sentAt: null,
    } as never);
    const loaded = await loadPricing(fakeDb, 10);
    expect(loaded.sent).toBe(false);
    expect(loaded.input.quotation.markupPercent).toBeNull();
  });
});
