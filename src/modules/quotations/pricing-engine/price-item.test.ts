import { describe, expect, it } from 'vitest';
import {
  earlyBird,
  hotelItem,
  input,
  rule,
  weekendSurcharge,
} from '../../../../test/helpers/pricing-engine.js';
import { priceItem } from './price-item.js';
import type { EngineItem, EngineRule } from './types.js';

const price = (rules: EngineRule[], item: EngineItem = hotelItem()) =>
  priceItem(item, input({ rules }, [item]));
const off = (ruleId: number) =>
  new Map([
    [ruleId, { isEnabled: false, disabledReason: 'Giá trọn gói', decidedBy: 7, decidedAt: '2026-11-22' }],
  ]);

describe('priceItem — phụ thu / giảm giá', () => {
  it('reproduces SPEC §6.5: weekend +15% on Saturday and early bird −5% on both nights', () => {
    const weekend = weekendSurcharge();
    const early = earlyBird();
    const r = price([weekend, early]);
    expect(r.serviceDates).toEqual(['2026-12-11', '2026-12-12']);
    expect(r).toMatchObject({
      costUnitPrice: 143.5,
      costTotalAmount: 2870,
      unitPrice: 160.72,
      totalAmount: 3214.4,
    });
    expect(r.adjustments).toEqual([
      expect.objectContaining({
        ruleId: weekend.id,
        kind: 'SURCHARGE',
        serviceDates: ['2026-12-12'],
        hitOccurrences: 1,
        unitDelta: 21,
        totalDelta: 210,
        isEnabled: true,
      }),
      expect.objectContaining({
        ruleId: early.id,
        kind: 'DISCOUNT',
        hitOccurrences: 2,
        unitDelta: -7,
        totalDelta: -140,
      }),
    ]);
    expect(r.markupSource).toBe('QUOTATION');
  });

  it('without rules: cost = base, sale = base × (1 + quotation markup)', () => {
    expect(price([])).toMatchObject({ costUnitPrice: 140, unitPrice: 156.8, adjustments: [] });
  });

  it('a disabled rule stays listed with its reason but leaves the numbers', () => {
    const weekend = weekendSurcharge();
    const r = price([weekend, earlyBird()], hotelItem({ decisions: off(weekend.id) }));
    expect(r.costUnitPrice).toBe(133);
    expect(r.adjustments[0]).toMatchObject({
      isEnabled: false,
      disabledReason: 'Giá trọn gói',
      decidedBy: 7,
    });
  });

  it('does not let extra properties on a stored decision overwrite fresh rule metadata or values', () => {
    const updated = rule({
      id: 42,
      code: 'NEW-CODE',
      name: 'New rule name',
      kind: 'DISCOUNT',
      value: { mode: 'PERCENT', amount: -10 },
    });
    const staleDecision = {
      isEnabled: true,
      disabledReason: null,
      decidedBy: null,
      decidedAt: null,
      ruleCode: 'OLD-CODE',
      ruleName: 'Old rule name',
      valueAmount: -5,
    };
    const r = price([updated], hotelItem({ decisions: new Map([[42, staleDecision]]) }));
    expect(r.adjustments[0]).toMatchObject({
      ruleId: 42,
      ruleCode: 'NEW-CODE',
      ruleName: 'New rule name',
      valueAmount: -10,
      unitDelta: -14,
      isEnabled: true,
    });
  });

  it('stacks a supplier rule with a general rule of the same kind (SPEC §10 Q1)', () => {
    const supplierSat = rule({
      supplierId: 30,
      value: { mode: 'AMOUNT', amount: 10, currency: 'USD' },
      conditions: [{ attribute: 'weekday', operator: 'in', values: ['6'] }],
    });
    const otherSupplier = rule({ supplierId: 31, value: { mode: 'PERCENT', amount: 50 } });
    const r = price([weekendSurcharge(), supplierSat, otherSupplier]);
    // T7: +21 (15%) + 10 → bình quân 2 đêm: 140 + 31/2
    expect(r.costUnitPrice).toBe(155.5);
    expect(r.adjustments.map((a) => a.source)).toEqual(['SUPPLIER', 'GENERAL']);
  });

  it('converts an AMOUNT rule from VND to the quotation currency', () => {
    const r = price([rule({ value: { mode: 'AMOUNT', amount: 250000, currency: 'VND' } })]);
    expect(r.adjustments[0]?.unitDelta).toBe(10);
    expect(r.costUnitPrice).toBe(150);
  });

  it('skips an AMOUNT rule it cannot convert and warns', () => {
    const item = hotelItem();
    const base = input({ rules: [rule({ value: { mode: 'AMOUNT', amount: 10, currency: 'USD' } })] }, [item]);
    const r = priceItem(item, { ...base, quotation: { ...base.quotation, currencyCode: 'EUR' } });
    expect(r.adjustments).toEqual([]);
    expect(r.warnings.map((w) => w.code)).toEqual(['RULE_CURRENCY_UNCONVERTIBLE']);
  });

  it('clamps a negative cost to 0', () => {
    const r = price([rule({ kind: 'DISCOUNT', value: { mode: 'PERCENT', amount: -120 } })]);
    expect(r.costUnitPrice).toBe(0);
    expect(r.warnings.map((w) => w.code)).toContain('NEGATIVE_COST_CLAMPED');
  });

  it('ignores paused, expired, other-category rules and unmet conditions', () => {
    const r = price([
      rule({ status: 'PAUSED' }),
      rule({ validTo: '2026-12-10' }),
      rule({ serviceCategories: ['TRANSPORT'] }),
      rule({ conditions: [{ attribute: 'event', operator: 'in', values: ['noel'] }] }),
      rule({ conditions: [{ attribute: 'group_size', operator: 'gte', value: 30 }] }),
    ]);
    expect(r.adjustments).toEqual([]);
  });

  it('matches events by date and counts every use of a non-hotel service on its day', () => {
    const noel = rule({
      serviceCategories: ['TRANSPORT'],
      conditions: [{ attribute: 'event', operator: 'in', values: ['noel'] }],
    });
    const bus = hotelItem({
      serviceCategory: 'TRANSPORT',
      dayNumber: 14,
      occurrenceCount: 2,
      starTierIds: [],
    });
    const r = price([noel], bus);
    expect(r.serviceDates).toEqual(['2026-12-24']);
    expect(r.adjustments[0]).toMatchObject({ hitOccurrences: 2, totalDelta: 420 });
    expect(r.costUnitPrice).toBe(161);
  });
});

describe('priceItem — FOC, markup, giá bán', () => {
  const focRule = (over: Partial<EngineRule> = {}) =>
    rule({ kind: 'FOC', value: null, focPolicy: { paid: 15, free: 1 }, ...over });

  it('uses the price cell FOC first and records no FOC rule', () => {
    const r = price([focRule()], hotelItem({ quantity: 16, priceFocPolicy: { paid: 15, free: 1 } }));
    expect(r).toMatchObject({
      supplierFocQuantity: 1,
      costQuantity: 15,
      focSource: 'PRICE',
      adjustments: [],
    });
  });

  it('falls back to one FOC rule (supplier first), and to 0 when it is disabled', () => {
    const general = focRule({ focPolicy: { paid: 10, free: 1 } });
    const supplier = focRule({ supplierId: 30 });
    const item = hotelItem({ quantity: 16 });
    expect(price([general, supplier], item)).toMatchObject({ supplierFocQuantity: 1, focSource: 'RULE' });
    expect(price([general, supplier], item).adjustments).toEqual([
      expect.objectContaining({ ruleId: supplier.id, kind: 'FOC', focQuantity: 1 }),
    ]);
    const disabled = price([supplier], hotelItem({ quantity: 16, decisions: off(supplier.id) }));
    expect(disabled).toMatchObject({ supplierFocQuantity: 0, costQuantity: 16, focSource: 'NONE' });
  });

  describe('tuỳ chọn FOC NCC giảm giá bán (supplierFocToCustomer)', () => {
    const withOption = (item: EngineItem, on: boolean) => {
      const base = input({ rules: [] }, [item]);
      return priceItem(item, { ...base, quotation: { ...base.quotation, supplierFocToCustomer: on } });
    };
    const cellFoc = (over: Partial<EngineItem> = {}) =>
      hotelItem({ quantity: 16, saleQuantity: 16, priceFocPolicy: { paid: 15, free: 1 }, ...over });

    it('tắt (mặc định): FOC NCC chỉ giảm vốn, SL tính bán giữ nguyên', () => {
      const item = cellFoc();
      const r = withOption(item, false);
      expect(r).toMatchObject({ supplierFocQuantity: 1, costQuantity: 15, saleQuantity: 16 });
      expect(r.totalAmount).toBe(Math.round(16 * item.occurrenceCount * r.unitPrice * 100) / 100);
    });

    it('bật: SL tính bán = SL − FOC NCC, tiền bán giảm đúng phần NCC tặng', () => {
      const off = withOption(cellFoc(), false);
      const on = withOption(cellFoc(), true);
      expect(on).toMatchObject({ supplierFocQuantity: 1, costQuantity: 15, saleQuantity: 15 });
      expect(on.unitPrice).toBe(off.unitPrice);
      expect(on.costTotalAmount).toBe(off.costTotalAmount);
      expect(on.totalAmount).toBeCloseTo((off.totalAmount * 15) / 16, 2);
    });

    it('bật: dùng cả FOC nhập tay', () => {
      const r = withOption(
        hotelItem({ quantity: 16, saleQuantity: 16, focMode: 'MANUAL', supplierFocQuantity: 2, costQuantity: 14 }),
        true,
      );
      expect(r.saleQuantity).toBe(14);
    });

    it('tắt: giữ SL tính bán đã sửa tay', () => {
      expect(withOption(cellFoc({ saleQuantity: 12 }), false).saleQuantity).toBe(12);
    });
  });

  describe('phụ thu phòng đơn theo dòng lưu trú (E1-06 / Q05)', () => {
    const withMarkup = (item: EngineItem, markupPercent: number | null) => {
      const base = input({ rules: [] }, [item]);
      return priceItem(item, { ...base, quotation: { ...base.quotation, markupPercent } });
    };

    it('số phòng đơn × số đêm × NET, bán = NET × (1 + markup chung) áp một lần', () => {
      // 2 phòng đơn, 2 đêm, 20 NET/đêm, markup 15% → NET 80, bán 23 × 4 = 92.
      const r = withMarkup(
        hotelItem({ occurrenceCount: 2, singleRoomCount: 2, singleSupplementPerNight: 20 }),
        15,
      );
      expect(r).toMatchObject({
        singleSupplementCost: 20,
        singleSupplementPrice: 23,
        singleSupplementCostTotal: 80,
        singleSupplementTotal: 92,
      });
    });

    it('không theo markup dòng / giá bán nhập tay; markup null coi như 0', () => {
      const manual = withMarkup(
        hotelItem({
          occurrenceCount: 1,
          singleRoomCount: 1,
          singleSupplementPerNight: 50,
          salePriceMode: 'MANUAL',
          unitPrice: 999,
        }),
        10,
      );
      expect(manual.singleSupplementTotal).toBe(55);
      expect(withMarkup(hotelItem({ singleRoomCount: 1, singleSupplementPerNight: 25 }), null)).toMatchObject({
        singleSupplementPrice: 25,
      });
    });

    it('0 phòng đơn, ô giá không có phụ thu hoặc không phải khách sạn → 0', () => {
      const zero = { singleSupplementCostTotal: 0, singleSupplementTotal: 0 };
      expect(withMarkup(hotelItem({ singleRoomCount: 0, singleSupplementPerNight: 20 }), 15)).toMatchObject(zero);
      expect(withMarkup(hotelItem({ singleRoomCount: 2, singleSupplementPerNight: null }), 15)).toMatchObject(zero);
      expect(
        withMarkup(
          hotelItem({ serviceCategory: 'DINING', singleRoomCount: 2, singleSupplementPerNight: 20 }),
          15,
        ),
      ).toMatchObject(zero);
    });

    it('Sale nhập tay tổng phụ thu của dòng → dùng đúng số đó; vốn vẫn tự tính', () => {
      // 2 phòng × 2 đêm × 20 NET: tự tính 92, nhập tay 50 → bán 50 (không nhân, không markup), vốn 80.
      const r = withMarkup(
        hotelItem({
          occurrenceCount: 2,
          singleRoomCount: 2,
          singleSupplementPerNight: 20,
          singleSupplementOverride: 50,
        }),
        15,
      );
      expect(r).toMatchObject({ singleSupplementCostTotal: 80, singleSupplementTotal: 50 });
      // Nhập 0 là số hợp lệ (miễn phụ thu), khác null (tự tính).
      expect(
        withMarkup(hotelItem({ singleRoomCount: 1, singleSupplementPerNight: 20, singleSupplementOverride: 0 }), 15)
          .singleSupplementTotal,
      ).toBe(0);
      // Không có phòng đơn / ô giá không có phụ thu vẫn nhận số nhập tay.
      expect(withMarkup(hotelItem({ singleSupplementOverride: 50 }), 15)).toMatchObject({
        singleSupplementCostTotal: 0,
        singleSupplementTotal: 50,
      });
      // Không phải khách sạn → bỏ qua.
      expect(
        withMarkup(hotelItem({ serviceCategory: 'DINING', singleSupplementOverride: 50 }), 15).singleSupplementTotal,
      ).toBe(0);
    });

    it('không làm đổi tiền dịch vụ của dòng (cộng vào tổng ở totalsOf)', () => {
      const plain = withMarkup(hotelItem({}), 15);
      const single = withMarkup(hotelItem({ singleRoomCount: 3, singleSupplementPerNight: 20 }), 15);
      expect(single.totalAmount).toBe(plain.totalAmount);
      expect(single.costTotalAmount).toBe(plain.costTotalAmount);
    });
  });

  it('keeps manual FOC and cost quantity', () => {
    const r = price(
      [focRule()],
      hotelItem({ quantity: 16, focMode: 'MANUAL', supplierFocQuantity: 2, costQuantity: 14 }),
    );
    expect(r).toMatchObject({
      supplierFocQuantity: 2,
      costQuantity: 14,
      focSource: 'MANUAL',
      adjustments: [],
    });
  });

  it('a matching MARKUP rule beats the quotation markup; the more specific rule wins', () => {
    const broad = rule({ kind: 'MARKUP', value: { mode: 'PERCENT', amount: 10 } });
    const specific = rule({
      kind: 'MARKUP',
      value: { mode: 'PERCENT', amount: 20 },
      conditions: [{ attribute: 'segment', operator: 'in', values: ['1'] }],
    });
    const r = price([broad, specific]);
    expect(r).toMatchObject({
      markupPercent: 20,
      markupSource: 'RULE',
      markupRuleId: specific.id,
      unitPrice: 168,
    });
    const disabled = price([specific], hotelItem({ decisions: off(specific.id) }));
    expect(disabled).toMatchObject({ markupPercent: 12, markupSource: 'QUOTATION' });
  });

  it('keeps a manual selling price and warns when it is below cost', () => {
    const r = price([weekendSurcharge()], hotelItem({ salePriceMode: 'MANUAL', unitPrice: 145 }));
    expect(r).toMatchObject({
      unitPrice: 145,
      markupPercent: null,
      markupSource: 'MANUAL',
      costUnitPrice: 150.5,
    });
    expect(r.warnings.map((w) => w.code)).toEqual(['SALE_BELOW_COST']);
  });

  it('manual-priced lines only take MARKUP rules (SPEC §10 Q4)', () => {
    const markup = rule({ kind: 'MARKUP', value: { mode: 'PERCENT', amount: 20 } });
    const r = price([weekendSurcharge(), markup], hotelItem({ priceSource: 'REQUESTED' }));
    expect(r.adjustments.map((a) => a.kind)).toEqual(['MARKUP']);
    expect(r).toMatchObject({ costUnitPrice: 140, unitPrice: 168 });
  });

  it('a line without a day skips rules and warns', () => {
    const r = price([weekendSurcharge()], hotelItem({ dayNumber: null }));
    expect(r).toMatchObject({ evaluated: false, serviceDates: [], costUnitPrice: 140, unitPrice: 156.8 });
    expect(r.warnings.map((w) => w.code)).toEqual(['ITEM_WITHOUT_DATE']);
  });

  it('passes non-service lines through untouched', () => {
    const item = hotelItem({ itemType: 'OTHER', baseCostUnitPrice: 5, unitPrice: 8, salePriceMode: 'AUTO' });
    const r = price([weekendSurcharge()], item);
    expect(r).toMatchObject({
      evaluated: false,
      costUnitPrice: 5,
      unitPrice: 8,
      salePriceMode: 'AUTO',
      adjustments: [],
    });
    expect(r.warnings).toEqual([]);
  });

  it('warns when a hotel stay is shorter than a MIN_STAY rule', () => {
    const minStay = rule({ kind: 'MIN_STAY', value: null, minNights: 3 });
    expect(price([minStay]).warnings).toEqual([
      expect.objectContaining({
        code: 'MIN_STAY_NOT_MET',
        ruleId: minStay.id,
        data: { minNights: 3, nights: 2 },
      }),
    ]);
  });
});
