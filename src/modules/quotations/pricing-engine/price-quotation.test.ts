import { describe, expect, it } from 'vitest';
import { earlyBird, hotelItem, input, weekendSurcharge } from '../../../../test/helpers/pricing-engine.js';
import { priceQuotation } from './price-quotation.js';

const rules = [weekendSurcharge(), earlyBird()];

describe('priceQuotation', () => {
  it('totals only the included lines and splits base cost from rule adjustments', () => {
    const extra = hotelItem({ id: 9002, included: false });
    const r = priceQuotation(input({ rules }, [hotelItem(), extra]));
    expect(r.items).toHaveLength(2);
    expect(r.totals).toEqual({
      baseCostAmount: 2800,
      adjustmentAmount: 70,
      totalCostAmount: 2870,
      totalAmount: 3214.4,
      grossMarginAmount: 344.4,
      marginPct: 10.71,
      pricePerPerson: 160.72,
      costPerPerson: 143.5,
    });
  });

  it('E1-06: cộng phụ thu phòng đơn của dòng đang áp dụng vào tổng, giá/khách chia khách trả tiền', () => {
    // 2 phòng đơn × 2 đêm × 20 NET = 80; bán 20 × 1,12 = 22,4 → 89,6. Dòng không cộng thì bỏ qua.
    const single = hotelItem({ singleRoomCount: 2, singleSupplementPerNight: 20 });
    const extra = hotelItem({ id: 9002, included: false, singleRoomCount: 5, singleSupplementPerNight: 99 });
    const r = priceQuotation(input({ rules }, [single, extra]));
    expect(r.items[0]).toMatchObject({ singleSupplementCostTotal: 80, singleSupplementTotal: 89.6 });
    expect(r.totals).toMatchObject({
      totalCostAmount: 2950,
      totalAmount: 3304,
      pricePerPerson: 165.2,
      costPerPerson: 147.5,
      grossMarginAmount: 354,
    });
  });

  it('warns below the margin floor with the extra price per person needed', () => {
    const r = priceQuotation(input({ rules, marginFloorPct: 12 }));
    // ceil2((2870 / 0,88 − 3214,4) / 20) = 2,35
    expect(r.warnings).toEqual([
      expect.objectContaining({
        code: 'BELOW_MARGIN_FLOOR',
        data: { floorPct: 12, marginPct: 10.71, gapPerPerson: 2.35 },
      }),
    ]);
    expect(priceQuotation(input({ rules, marginFloorPct: 10 })).warnings).toEqual([]);
  });

  it('warns when the effective markup is outside the segment range', () => {
    const r = priceQuotation(input({ rules, segment: { markupMin: 15, markupMax: 25 } }));
    expect(r.warnings).toEqual([
      expect.objectContaining({
        code: 'MARKUP_OUT_OF_SEGMENT_RANGE',
        data: { markupPct: 12, markupMin: 15, markupMax: 25 },
      }),
    ]);
    expect(priceQuotation(input({ rules, segment: { markupMin: 10, markupMax: null } })).warnings).toEqual(
      [],
    );
  });

  it('collects line warnings and does not mutate its input', () => {
    const data = input({ rules }, [hotelItem({ dayNumber: null })]);
    const snapshot = structuredClone(data);
    const r = priceQuotation(data);
    expect(r.warnings.map((w) => w.code)).toEqual(['ITEM_WITHOUT_DATE']);
    expect(data).toEqual(snapshot);
  });
});
