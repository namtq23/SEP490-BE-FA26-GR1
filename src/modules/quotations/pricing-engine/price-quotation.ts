import { round } from '../quotation-pricing.js';
import { priceItem } from './price-item.js';
import type { EngineInput, ItemResult, PricingResult, PricingTotals, PricingWarning } from './types.js';

const ceil2 = (n: number) => Math.ceil(round(n * 100, 6)) / 100;
const fmt = (n: number) => n.toLocaleString('vi-VN', { maximumFractionDigits: 2 });

/** Tổng của các dòng đang được cộng (khớp cách `recalculate_quotation` cộng `v_active_quotation_items`). */
export function totalsOf(items: ItemResult[], payingGuests: number): PricingTotals {
  const sum = (f: (i: ItemResult) => number) =>
    round(
      items.reduce((s, i) => s + f(i), 0),
      2,
    );
  // Tổng = tiền dịch vụ + phụ thu phòng đơn của dòng lưu trú (E1-06), khớp recalculate_quotation (0048).
  const totalCostAmount = sum((i) => i.costTotalAmount + i.singleSupplementCostTotal);
  const totalAmount = sum((i) => i.totalAmount + i.singleSupplementTotal);
  const adjustmentAmount = sum((i) =>
    i.adjustments.filter((a) => a.isEnabled && a.totalDelta !== null).reduce((s, a) => s + a.totalDelta!, 0),
  );
  const grossMarginAmount = round(totalAmount - totalCostAmount, 2);
  return {
    baseCostAmount: round(totalCostAmount - adjustmentAmount, 2),
    adjustmentAmount,
    totalCostAmount,
    totalAmount,
    grossMarginAmount,
    marginPct: totalAmount > 0 ? round((grossMarginAmount / totalAmount) * 100, 2) : 0,
    pricePerPerson: payingGuests > 0 ? round(totalAmount / payingGuests, 2) : 0,
    costPerPerson: payingGuests > 0 ? round(totalCostAmount / payingGuests, 2) : 0,
  };
}

/** Cảnh báo cấp báo giá (SPEC §7): sàn lãi gộp, markup ngoài khoảng của phân khúc. */
export function quotationWarnings(t: PricingTotals, input: EngineInput): PricingWarning[] {
  const warnings: PricingWarning[] = [];
  if (t.totalAmount <= 0 && t.totalCostAmount <= 0) return warnings;
  const pax = input.quotation.payingGuestCount;
  const floor = input.marginFloorPct;
  if (floor !== null && floor < 100 && t.marginPct < floor) {
    const required = t.totalCostAmount / (1 - floor / 100);
    const gapPerPerson = pax > 0 ? ceil2((required - t.totalAmount) / pax) : null;
    warnings.push({
      code: 'BELOW_MARGIN_FLOOR',
      message: `Lãi gộp ${fmt(t.marginPct)}% dưới sàn ${fmt(floor)}%`,
      data: { floorPct: floor, marginPct: t.marginPct, gapPerPerson },
    });
  }
  const seg = input.segment;
  if (seg && t.totalCostAmount > 0) {
    const markupPct = round((t.grossMarginAmount / t.totalCostAmount) * 100, 2);
    const low = seg.markupMin !== null && markupPct < seg.markupMin;
    const high = seg.markupMax !== null && markupPct > seg.markupMax;
    if (low || high)
      warnings.push({
        code: 'MARKUP_OUT_OF_SEGMENT_RANGE',
        message: `Markup ${fmt(markupPct)}% ngoài khoảng của phân khúc (${fmt(seg.markupMin ?? 0)}–${seg.markupMax === null ? '…' : fmt(seg.markupMax)}%)`,
        data: { markupPct, markupMin: seg.markupMin, markupMax: seg.markupMax },
      });
  }
  return warnings;
}

/**
 * Engine áp quy tắc giá cho cả báo giá (SPEC §6). Hàm thuần: cùng đầu vào → cùng kết quả,
 * không đọc DB, không đổi đầu vào. Tổng chỉ tính trên dòng `included`.
 */
export function priceQuotation(input: EngineInput): PricingResult {
  const items = input.items.map((item) => priceItem(item, input));
  const includedIds = new Set(input.items.filter((i) => i.included).map((i) => i.id));
  const included = items.filter((i) => includedIds.has(i.itemId));
  const totals = totalsOf(included, input.quotation.payingGuestCount);
  return {
    items,
    totals,
    warnings: [...items.flatMap((i) => i.warnings), ...quotationWarnings(totals, input)],
  };
}
