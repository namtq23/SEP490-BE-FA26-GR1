import { describe, expect, it } from 'vitest';
import type { AdjustmentResult, ItemResult, PricingResult } from './pricing-engine/index.js';
import { adjustmentView, driftOf, itemView, ruleSummary, storedResult } from './quotation-pricing-view.js';

function adjustment(over: Partial<AdjustmentResult> = {}): AdjustmentResult {
  return {
    ruleId: 1,
    ruleCode: 'QT-0001',
    ruleName: 'Phụ thu cuối tuần',
    kind: 'SURCHARGE',
    source: 'GENERAL',
    valueMode: 'PERCENT',
    valueAmount: 15,
    valueCurrency: null,
    focPaidQuantity: null,
    focFreeQuantity: null,
    serviceDates: ['2026-12-12'],
    hitOccurrences: 1,
    unitDelta: 21,
    totalDelta: 210,
    focQuantity: null,
    isEnabled: true,
    disabledReason: null,
    decidedBy: null,
    decidedAt: null,
    ...over,
  };
}

function itemResult(over: Partial<ItemResult> = {}): ItemResult {
  return {
    itemId: 1,
    evaluated: true,
    serviceDates: ['2026-12-11', '2026-12-12'],
    supplierFocQuantity: 0,
    costQuantity: 10,
    saleQuantity: 10,
    singleSupplementCost: 0,
    singleSupplementPrice: 0,
    singleSupplementCostTotal: 0,
    singleSupplementTotal: 0,
    focSource: 'NONE',
    adjustments: [],
    baseCostUnitPrice: 140,
    costUnitPrice: 161,
    markupPercent: 15,
    markupSource: 'RULE',
    markupRuleId: 1,
    salePriceMode: 'AUTO',
    unitPrice: 185.15,
    costTotalAmount: 1610,
    totalAmount: 1851.5,
    warnings: [],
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

describe('adjustmentView', () => {
  it('maps value/focPolicy objects when present', () => {
    expect(adjustmentView(adjustment())).toMatchObject({
      value: { mode: 'PERCENT', amount: 15, currency: null },
      focPolicy: null,
    });
  });

  it('nulls value when there is no valueMode, and focPolicy when FOC quantities are missing', () => {
    const v = adjustmentView(adjustment({ valueMode: null, valueAmount: null }));
    expect(v.value).toBeNull();
    const withFoc = adjustmentView(adjustment({ focPaidQuantity: 1, focFreeQuantity: 7 }));
    expect(withFoc.focPolicy).toEqual({ paid: 1, free: 7 });
  });
});

describe('storedResult', () => {
  it('MANUAL salePriceMode wins over an enabled MARKUP rule', () => {
    const row = itemRow({ salePriceMode: 'MANUAL' });
    const r = storedResult(row, [adjustment({ kind: 'MARKUP', ruleId: 9 })], itemResult());
    expect(r.markupSource).toBe('MANUAL');
    expect(r.markupRuleId).toBeNull();
  });

  it('falls back to QUOTATION markup when no rule is enabled and mode is AUTO', () => {
    const row = itemRow({ salePriceMode: 'AUTO' });
    const r = storedResult(row, [adjustment({ kind: 'MARKUP', isEnabled: false })], itemResult());
    expect(r.markupSource).toBe('QUOTATION');
    expect(r.markupRuleId).toBeNull();
  });

  it('uses the enabled MARKUP rule id when AUTO and a rule is on', () => {
    const row = itemRow({ salePriceMode: 'AUTO' });
    const r = storedResult(row, [adjustment({ kind: 'MARKUP', ruleId: 9 })], itemResult());
    expect(r.markupSource).toBe('RULE');
    expect(r.markupRuleId).toBe(9);
  });

  it('focSource: MANUAL mode beats everything', () => {
    const row = itemRow({ focMode: 'MANUAL', focPaidQuantity: 1, focFreeQuantity: 7 });
    const r = storedResult(row, [adjustment({ kind: 'FOC' })], itemResult());
    expect(r.focSource).toBe('MANUAL');
  });

  it('focSource: an enabled FOC rule wins over a priced FOC policy', () => {
    const row = itemRow({ focMode: 'AUTO', focPaidQuantity: 1, focFreeQuantity: 7 });
    const r = storedResult(row, [adjustment({ kind: 'FOC', isEnabled: true })], itemResult());
    expect(r.focSource).toBe('RULE');
  });

  it('focSource: PRICE when no FOC rule is enabled but the price carries a FOC policy', () => {
    const row = itemRow({ focMode: 'AUTO', focPaidQuantity: 1, focFreeQuantity: 7 });
    const r = storedResult(row, [], itemResult());
    expect(r.focSource).toBe('PRICE');
  });

  it('focSource: NONE when nothing applies', () => {
    const row = itemRow({ focMode: 'AUTO', focPaidQuantity: null, focFreeQuantity: null });
    const r = storedResult(row, [], itemResult());
    expect(r.focSource).toBe('NONE');
  });

  it('coerces numeric string columns to numbers', () => {
    const row = itemRow();
    const r = storedResult(row, [], itemResult());
    expect(r.baseCostUnitPrice).toBe(140);
    expect(r.costUnitPrice).toBe(161);
    expect(r.unitPrice).toBe(185.15);
    expect(r.markupPercent).toBe(15);
  });

  it('markupPercent stays null when the row has no markup', () => {
    const row = itemRow({ markupPercent: null });
    const r = storedResult(row, [], itemResult());
    expect(r.markupPercent).toBeNull();
  });
});

describe('itemView', () => {
  it('net() is null when there is no source price', () => {
    const row = itemRow({ sourceUnitPrice: null, sourceCurrencyCode: null });
    const v = itemView(itemResult(), row, true);
    expect(v.net).toBeNull();
  });

  it('net() returns amount/currency/conversionRate when a source price exists', () => {
    const row = itemRow({ sourceUnitPrice: '140', sourceCurrencyCode: 'USD', conversionRate: '1' });
    const v = itemView(itemResult(), row, true);
    expect(v.net).toEqual({ amount: 140, currencyCode: 'USD', conversionRate: 1 });
  });

  it('net() conversionRate is null when the row has no stored rate', () => {
    const row = itemRow({ sourceUnitPrice: '140', sourceCurrencyCode: 'USD', conversionRate: null });
    const v = itemView(itemResult(), row, true);
    expect(v.net).toMatchObject({ conversionRate: null });
  });

  it('passes through the included flag and maps adjustments/markup', () => {
    const row = itemRow();
    const v = itemView(itemResult({ adjustments: [adjustment()] }), row, false);
    expect(v.included).toBe(false);
    expect(v.adjustments).toHaveLength(1);
    expect(v.markup).toEqual({ percent: 15, source: 'RULE', ruleId: 1 });
  });
});

describe('ruleSummary', () => {
  it('ON when every item has the rule enabled', () => {
    const items = [
      itemResult({ itemId: 1, adjustments: [adjustment({ ruleId: 5, totalDelta: 10 })] }),
      itemResult({ itemId: 2, adjustments: [adjustment({ ruleId: 5, totalDelta: 20 })] }),
    ];
    const [s] = ruleSummary(items);
    expect(s).toMatchObject({ ruleId: 5, state: 'ON', totalDelta: 30, itemIds: [1, 2] });
  });

  it('OFF when no item has the rule enabled', () => {
    const items = [itemResult({ itemId: 1, adjustments: [adjustment({ ruleId: 5, isEnabled: false })] })];
    const [s] = ruleSummary(items);
    expect(s).toMatchObject({ state: 'OFF', totalDelta: 0 });
  });

  it('PARTIAL when only some items have the rule enabled', () => {
    const items = [
      itemResult({ itemId: 1, adjustments: [adjustment({ ruleId: 5, isEnabled: true, totalDelta: 10 })] }),
      itemResult({ itemId: 2, adjustments: [adjustment({ ruleId: 5, isEnabled: false })] }),
    ];
    const [s] = ruleSummary(items);
    expect(s).toMatchObject({ state: 'PARTIAL', totalDelta: 10 });
  });

  it('groups separate rules independently', () => {
    const items = [itemResult({ itemId: 1, adjustments: [adjustment({ ruleId: 5 }), adjustment({ ruleId: 6 })] })];
    expect(ruleSummary(items)).toHaveLength(2);
  });
});

describe('driftOf', () => {
  const fresh = (items: ItemResult[]): PricingResult => ({
    items,
    totals: {
      baseCostAmount: 0,
      adjustmentAmount: 0,
      totalCostAmount: 0,
      totalAmount: 0,
      grossMarginAmount: 0,
      marginPct: 0,
      pricePerPerson: 0,
      costPerPerson: 0,
    },
    warnings: [],
  });

  it('skips items the fresh engine did not evaluate', () => {
    const stored = [itemResult({ itemId: 1 })];
    const result = fresh([itemResult({ itemId: 1, evaluated: false })]);
    expect(driftOf(stored, result)).toEqual([]);
  });

  it('skips items missing from the fresh result entirely', () => {
    const stored = [itemResult({ itemId: 1 })];
    expect(driftOf(stored, fresh([]))).toEqual([]);
  });

  it('reports RULE_ADDED when the fresh result has a rule the stored one lacks', () => {
    const stored = [itemResult({ itemId: 1, adjustments: [] })];
    const result = fresh([itemResult({ itemId: 1, adjustments: [adjustment({ ruleId: 9 })] })]);
    expect(driftOf(stored, result)).toMatchObject([{ itemId: 1, reason: 'RULE_ADDED', ruleId: 9 }]);
  });

  it('reports RULE_REMOVED when the stored adjustment is no longer produced', () => {
    const stored = [itemResult({ itemId: 1, adjustments: [adjustment({ ruleId: 9 })] })];
    const result = fresh([itemResult({ itemId: 1, adjustments: [] })]);
    expect(driftOf(stored, result)).toMatchObject([{ itemId: 1, reason: 'RULE_REMOVED', ruleId: 9 }]);
  });

  it('reports RULE_CHANGED when unitDelta differs between stored and fresh', () => {
    const stored = [itemResult({ itemId: 1, adjustments: [adjustment({ ruleId: 9, unitDelta: 10 })] })];
    const result = fresh([itemResult({ itemId: 1, adjustments: [adjustment({ ruleId: 9, unitDelta: 20 })] })]);
    const drift = driftOf(stored, result);
    expect(drift).toMatchObject([{ itemId: 1, reason: 'RULE_CHANGED', ruleId: 9 }]);
    expect(drift[0]).toMatchObject({
      storedCostUnitPrice: stored[0]!.costUnitPrice,
      freshCostUnitPrice: result.items[0]!.costUnitPrice,
    });
  });

  it('no drift when stored and fresh adjustments match exactly', () => {
    const adj = adjustment({ ruleId: 9, unitDelta: 10, valueAmount: 15, focQuantity: null, hitOccurrences: 1 });
    const stored = [itemResult({ itemId: 1, adjustments: [adj] })];
    const result = fresh([itemResult({ itemId: 1, adjustments: [adj] })]);
    expect(driftOf(stored, result)).toEqual([]);
  });

  it('null vs 0 is not drift (same() treats them as equal)', () => {
    const stored = [itemResult({ itemId: 1, adjustments: [adjustment({ ruleId: 9, unitDelta: null })] })];
    const result = fresh([itemResult({ itemId: 1, adjustments: [adjustment({ ruleId: 9, unitDelta: 0 })] })]);
    expect(driftOf(stored, result)).toEqual([]);
  });

  it('reports RULE_CHANGED when ruleName or ruleCode changes', () => {
    const stored = [
      itemResult({
        itemId: 1,
        adjustments: [adjustment({ ruleId: 9, ruleName: 'Old name', ruleCode: 'R-01' })],
      }),
    ];
    const renamed = fresh([
      itemResult({
        itemId: 1,
        adjustments: [adjustment({ ruleId: 9, ruleName: 'New name', ruleCode: 'R-01' })],
      }),
    ]);
    expect(driftOf(stored, renamed)).toMatchObject([{ itemId: 1, reason: 'RULE_CHANGED', ruleId: 9 }]);
  });
});
