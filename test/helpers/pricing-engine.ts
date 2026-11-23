import type {
  EngineInput,
  EngineItem,
  EngineRule,
} from '../../src/modules/quotations/pricing-engine/index.js';

/**
 * Dữ liệu mẫu cho test engine giá: ví dụ Furama ở SPEC §6.5.
 * Báo giá USD, tỷ giá 25.000 VND/USD, đi T6 11/12/2026, 3 đêm, 20 khách + 1 FOC đoàn, markup 12%.
 * Tính giá ngày 01/10/2026 (đặt trước 71 ngày).
 */
let seq = 0;

export function rule(over: Partial<EngineRule> = {}): EngineRule {
  seq += 1;
  return {
    id: seq,
    code: `QT-${String(seq).padStart(4, '0')}`,
    name: `Quy tắc ${seq}`,
    kind: 'SURCHARGE',
    serviceCategories: ['ACCOMMODATION'],
    supplierId: null,
    value: { mode: 'PERCENT', amount: 15 },
    focPolicy: null,
    minNights: null,
    conditions: [],
    validFrom: '2026-01-01',
    validTo: '2027-12-31',
    status: 'ACTIVE',
    ...over,
  };
}

/** Furama Deluxe: 10 phòng × 2 đêm (T6 11/12, T7 12/12), NET 140 USD, KS 4★ (hạng 2), Việt Nam (1). */
export function hotelItem(over: Partial<EngineItem> = {}): EngineItem {
  return {
    id: 9001,
    itemType: 'SERVICE',
    priceSource: 'REPOSITORY',
    serviceCategory: 'ACCOMMODATION',
    dayNumber: 1,
    supplierId: 30,
    starTierIds: [2],
    regionId: 1,
    quantity: 10,
    occurrenceCount: 2,
    costQuantity: 10,
    saleQuantity: 10,
    supplierFocQuantity: 0,
    focMode: 'AUTO',
    priceFocPolicy: null,
    baseCostUnitPrice: 140,
    salePriceMode: 'AUTO',
    unitPrice: 0,
    included: true,
    decisions: new Map(),
    ...over,
  };
}

export function input(over: Partial<EngineInput> = {}, items: EngineItem[] = [hotelItem()]): EngineInput {
  return {
    quotation: {
      startDate: '2026-12-11',
      endDate: '2026-12-14',
      pricingDate: '2026-10-01',
      payingGuestCount: 20,
      focGuestCount: 1,
      marketSegmentId: 1,
      currencyCode: 'USD',
      exchangeRateBaseCurrency: 'VND',
      exchangeRate: 25000,
      markupPercent: 12,
    },
    items,
    rules: [],
    seasons: [{ id: 5, startDate: '2026-10-01', endDate: '2027-03-31', priority: 5, disabled: false }],
    events: [{ code: 'noel', disabled: false, ranges: [{ from: '2026-12-24', to: '2027-01-01' }] }],
    segment: null,
    marginFloorPct: null,
    ...over,
  };
}

/** Phụ thu cuối tuần +15% đêm T7, KS 4–5★ (QT-0007 ở SPEC). */
export const weekendSurcharge = (over: Partial<EngineRule> = {}) =>
  rule({
    name: 'Phụ thu cuối tuần 4–5★',
    conditions: [
      { attribute: 'weekday', operator: 'in', values: ['6'] },
      { attribute: 'star_tier', operator: 'in', values: ['2', '3'] },
    ],
    ...over,
  });

/** Early bird −5% khi đặt trước ≥ 60 ngày (QT-0012 ở SPEC). */
export const earlyBird = (over: Partial<EngineRule> = {}) =>
  rule({
    name: 'Early bird',
    kind: 'DISCOUNT',
    value: { mode: 'PERCENT', amount: -5 },
    conditions: [{ attribute: 'days_before', operator: 'gte', value: 60 }],
    ...over,
  });
