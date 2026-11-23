import { describe, expect, it } from 'vitest';
import {
  earlyBird,
  hotelItem,
  input,
  rule,
  weekendSurcharge,
} from '../../../../test/helpers/pricing-engine.js';
import { planTarget, roundUpTo, suggestThresholds } from './price-advice.js';
import { priceQuotation } from './price-quotation.js';

const rules = [weekendSurcharge(), earlyBird()];
// Giá hiện tại: 160,72/khách ở markup 12% (xem price-quotation.test.ts).
const base = () => input({ rules });
const priceAt = (markupPercent: number) =>
  priceQuotation({ ...base(), quotation: { ...base().quotation, markupPercent } }).totals;

describe('roundUpTo', () => {
  it.each([
    [160.72, 5, 165],
    [165, 5, 165],
    [165.01, 5, 170],
    [160.72, 1, 161],
    [161, 1, 161],
    [160.72, 10, 170],
    [170, 10, 170],
  ])('%s làm tròn lên bội %s = %s', (value, step, expected) => {
    expect(roundUpTo(value, step)).toBe(expected);
  });
});

describe('planTarget — giá mục tiêu', () => {
  it('tìm markup nhỏ nhất đạt giá/khách mong muốn', () => {
    const plan = planTarget(base(), { targetPricePerPerson: 175 });
    expect(plan.feasible).toBe(true);
    expect(plan.current).toMatchObject({ markupPercent: 12, pricePerPerson: 160.72 });
    expect(plan.proposed.markupPercent).toBeGreaterThan(12);
    expect(plan.proposed.pricePerPerson).toBeGreaterThanOrEqual(175);
    expect(plan.proposed.pricePerPerson).toBeLessThan(175.01);
    // Nhỏ nhất: bớt một bước markup thì không còn đạt.
    expect(priceAt(plan.proposed.markupPercent - 0.0001).pricePerPerson).toBeLessThan(175);
    expect(plan.roundingAdded).toBe(0);
  });

  it('markup đề xuất có tối đa 4 chữ số lẻ (khớp NUMERIC(8,4))', () => {
    const { markupPercent } = planTarget(base(), { targetPricePerPerson: 175 }).proposed;
    expect(Math.round(markupPercent * 10_000) / 10_000).toBe(markupPercent);
  });

  it('đạt % lãi gộp mong muốn', () => {
    const plan = planTarget(base(), { targetMarginPct: 18.5 });
    expect(plan.feasible).toBe(true);
    expect(plan.current.marginPct).toBe(10.71);
    expect(plan.proposed.marginPct).toBeGreaterThanOrEqual(18.5);
    expect(plan.proposed.marginPct).toBeLessThan(18.6);
  });

  it('% lãi ưu tiên hơn giá mục tiêu khi gửi cả hai', () => {
    const both = planTarget(base(), { targetMarginPct: 18.5, targetPricePerPerson: 999 });
    expect(both.proposed.marginPct).toBeLessThan(18.6);
  });

  it('mục tiêu thấp hơn giá vốn thì không khả thi và giữ nguyên hiện tại', () => {
    const plan = planTarget(base(), { targetPricePerPerson: 100 });
    expect(plan).toMatchObject({ feasible: false, reason: 'BELOW_COST' });
    expect(plan.proposed).toEqual(plan.current);
  });

  it('mục tiêu vượt khả năng markup tối đa thì không khả thi', () => {
    expect(planTarget(base(), { targetPricePerPerson: 1_000_000 })).toMatchObject({
      feasible: false,
      reason: 'UNREACHABLE',
    });
  });

  it('không điều chỉnh được khi mọi dòng giá bán nhập tay', () => {
    const items = [hotelItem({ salePriceMode: 'MANUAL', unitPrice: 160 })];
    const plan = planTarget(input({ rules }, items), { targetPricePerPerson: 175 });
    expect(plan).toMatchObject({ feasible: false, reason: 'NOTHING_TO_ADJUST', fixedItemCount: 1 });
  });

  it('dòng nhập tay giữ nguyên, chỉ dòng tự động theo markup', () => {
    const items = [hotelItem(), hotelItem({ id: 9002, salePriceMode: 'MANUAL', unitPrice: 160 })];
    const plan = planTarget(input({ rules }, items), { targetPricePerPerson: 400 });
    expect(plan).toMatchObject({ feasible: true, fixedItemCount: 1, adjustableItemCount: 1 });
    expect(plan.proposed.pricePerPerson).toBeGreaterThanOrEqual(400);
  });

  it('cảnh báo sàn lãi gộp cho kết quả đề xuất', () => {
    const plan = planTarget(input({ rules, marginFloorPct: 30 }), { targetPricePerPerson: 175 });
    expect(plan.warnings.map((w) => w.code)).toContain('BELOW_MARGIN_FLOOR');
  });
});

describe('planTarget — làm tròn giá/khách', () => {
  it('làm tròn lên bội 5, phần chênh cộng vào markup', () => {
    const plan = planTarget(base(), { roundTo: 5 });
    // 160,72 → 165; cộng thêm 4,28
    expect(plan.requestedPricePerPerson).toBe(165);
    expect(plan.roundingAdded).toBe(4.28);
    expect(plan.roundTo).toBe(5);
    expect(plan.proposed.markupPercent).toBeGreaterThan(plan.current.markupPercent);
    expect(plan.proposed.pricePerPerson).toBeGreaterThanOrEqual(165);
    expect(plan.proposed.pricePerPerson).toBeLessThan(165.01);
  });

  it('làm tròn lên cả giá mục tiêu: 175,30 → 176 (bội 1)', () => {
    const plan = planTarget(base(), { targetPricePerPerson: 175.3, roundTo: 1 });
    expect(plan.requestedPricePerPerson).toBe(176);
    expect(plan.roundingAdded).toBe(0.7);
  });

  it('làm tròn sau khi tính ra giá từ % lãi', () => {
    const plan = planTarget(base(), { targetMarginPct: 18.5, roundTo: 10 });
    expect(plan.requestedPricePerPerson % 10).toBe(0);
    expect(plan.proposed.marginPct).toBeGreaterThanOrEqual(18.5);
  });

  it('không có mức làm tròn thì không cộng thêm gì', () => {
    expect(planTarget(base(), { targetPricePerPerson: 175 }).roundTo).toBeNull();
  });
});

describe('suggestThresholds — gợi ý ngưỡng', () => {
  const TODAY = '2026-10-01';

  it('đề xuất dời ngày đi để bỏ phụ thu cuối tuần, nêu rõ lý do và mức tiết kiệm', () => {
    // Đi T6 11/12: đêm T7 12/12 dính phụ thu +15%. Sớm 1 ngày (T5 10/12) thì hết đêm T7.
    const found = suggestThresholds(base(), TODAY).filter((s) => s.kind === 'SHIFT_DATE');
    const s = found.find((x) => x.reasons.some((r) => r.effect === 'LOST'))!;
    expect(s.change).toEqual({ startDate: '2026-12-10', endDate: '2026-12-13' });
    expect(s.title).toContain('Thứ Năm 10/12/2026');
    expect(s.reasons).toEqual([
      expect.objectContaining({ kind: 'SURCHARGE', effect: 'LOST', valueText: '+15%' }),
    ]);
    expect(s.detail).toMatch(/^Bỏ được/);
    expect(s.savingPerPerson).toBeGreaterThan(0);
    expect(s.pricePerPerson.to).toBeLessThan(s.pricePerPerson.from);
    expect(s.pricePerPerson.from).toBe(160.72);
  });

  it('cùng một lợi ích thì chỉ giữ thay đổi nhỏ nhất (không liệt kê +2, +3 ngày nữa)', () => {
    const shifts = suggestThresholds(base(), TODAY).filter((s) => s.kind === 'SHIFT_DATE');
    const lostSurcharge = shifts.filter((s) => s.reasons.some((r) => r.effect === 'LOST'));
    expect(lostSurcharge).toHaveLength(1);
  });

  it('đề xuất thêm khách để được giảm theo cỡ đoàn', () => {
    const groupDiscount = rule({
      name: 'Đoàn từ 23 khách',
      kind: 'DISCOUNT',
      value: { mode: 'PERCENT', amount: -5 },
      conditions: [{ attribute: 'group_size', operator: 'gte', value: 23 }],
    });
    const found = suggestThresholds(input({ rules: [groupDiscount] }), TODAY).filter(
      (s) => s.kind === 'ADD_GUESTS',
    );
    // Cỡ đoàn tính cả 1 FOC: 20 + 1 = 21 → cần 22 khách trả tiền (22 + 1 = 23)
    expect(found).toHaveLength(1);
    expect(found[0]).toMatchObject({ change: { payingGuestCount: 22 } });
    expect(found[0]!.title).toContain('Thêm 2 khách');
    expect(found[0]!.reasons).toEqual([
      expect.objectContaining({ kind: 'DISCOUNT', effect: 'GAINED', valueText: '−5%' }),
    ]);
    expect(found[0]!.detail).toContain('Đoàn từ 23 khách');
  });

  it('không gợi ý thêm khách chỉ vì giá chia đều (chưa có quy tắc nào mới trúng)', () => {
    const found = suggestThresholds(base(), TODAY).filter((s) => s.kind === 'ADD_GUESTS');
    expect(found).toEqual([]);
  });

  it('không gợi ý ngày đã qua', () => {
    // Hôm nay là 11/12: không đề xuất lùi về ngày trước đó.
    const found = suggestThresholds(base(), '2026-12-11').filter((s) => s.kind === 'SHIFT_DATE');
    expect(found.every((s) => s.change.startDate! >= '2026-12-11')).toBe(true);
  });

  it('không có quy tắc thì không có gợi ý; sắp xếp theo mức tiết kiệm giảm dần', () => {
    expect(suggestThresholds(input({ rules: [] }), TODAY)).toEqual([]);
    const groupDiscount = rule({
      name: 'Đoàn 23+',
      kind: 'DISCOUNT',
      value: { mode: 'PERCENT', amount: -5 },
      conditions: [{ attribute: 'group_size', operator: 'gte', value: 23 }],
    });
    const all = suggestThresholds(input({ rules: [...rules, groupDiscount] }), TODAY);
    const savings = all.map((s) => s.savingPerPerson);
    expect(savings).toEqual([...savings].sort((a, b) => b - a));
  });
});
