import { round } from '../quotation-pricing.js';
import { addDays, weekdayOf } from './calendar.js';
import { priceQuotation, quotationWarnings } from './price-quotation.js';
import type { AdjustmentResult, EngineInput, PricingTotals, PricingWarning } from './types.js';

/**
 * UC-Q08: gợi ý ngưỡng, giá mục tiêu và làm tròn — hàm thuần chạy lại engine giá với đầu vào đã chỉnh.
 * Không ghi gì; Sale xem rồi mới áp dụng bằng PATCH header (markup, số khách, ngày đi).
 */

const MAX_MARKUP = 1000;
const EPS = 1e-6;
/** markup_percent là NUMERIC(8,4). */
const MARKUP_STEP = 0.0001;

// ---------------------------------------------------------------- Giá mục tiêu / làm tròn

export interface TargetRequest {
  /** Giá bán/khách mong muốn (tiền báo giá). */
  targetPricePerPerson?: number;
  /** % lãi gộp mong muốn (< 100). Ưu tiên hơn `targetPricePerPerson` nếu gửi cả hai. */
  targetMarginPct?: number;
  /** Làm tròn giá/khách lên bội số này (1, 5, 10…); phần chênh cộng vào markup. */
  roundTo?: number;
}

export interface MarkupSnapshot {
  markupPercent: number;
  pricePerPerson: number;
  totalAmount: number;
  marginPct: number;
}

export interface TargetPlan {
  feasible: boolean;
  /** Lý do không đạt được (khi `feasible` = false). */
  reason: 'BELOW_COST' | 'UNREACHABLE' | 'NOTHING_TO_ADJUST' | null;
  current: MarkupSnapshot;
  /** Markup áp dụng cho các dòng giá bán tự động; bằng `current` khi không khả thi. */
  proposed: MarkupSnapshot;
  /** Giá/khách sau khi (nếu có) làm tròn lên — mục tiêu mà markup được tính để đạt. */
  requestedPricePerPerson: number;
  /** Phần cộng thêm do làm tròn lên bội số. */
  roundingAdded: number;
  roundTo: number | null;
  /** Dòng bị bỏ qua vì không theo markup báo giá (giá bán nhập tay hoặc quy tắc MARKUP riêng). */
  fixedItemCount: number;
  adjustableItemCount: number;
  warnings: PricingWarning[];
}

const withMarkup = (input: EngineInput, markupPercent: number): EngineInput => ({
  ...input,
  quotation: { ...input.quotation, markupPercent },
});

const totalsAt = (input: EngineInput, markupPercent: number) =>
  priceQuotation(withMarkup(input, markupPercent)).totals;

const snapshot = (markupPercent: number, t: PricingTotals): MarkupSnapshot => ({
  markupPercent,
  pricePerPerson: t.pricePerPerson,
  totalAmount: t.totalAmount,
  marginPct: t.marginPct,
});

/** Làm tròn lên bội số của `step` (bỏ sai số dấu phẩy động). */
export const roundUpTo = (value: number, step: number) => Math.ceil(round(value / step, 6) - EPS) * step;

/** Markup nhỏ nhất (đến 4 chữ số lẻ) để `metric` đạt `target`; null nếu markup tối đa vẫn không đủ. */
function minMarkupFor(
  input: EngineInput,
  metric: (t: PricingTotals) => number,
  target: number,
): number | null {
  if (metric(totalsAt(input, MAX_MARKUP)) < target - EPS) return null;
  if (metric(totalsAt(input, 0)) >= target - EPS) return 0;
  let lo = 0;
  let hi = MAX_MARKUP;
  for (let i = 0; i < 50 && hi - lo > MARKUP_STEP / 4; i++) {
    const mid = (lo + hi) / 2;
    if (metric(totalsAt(input, mid)) >= target - EPS) hi = mid;
    else lo = mid;
  }
  let m = round(Math.ceil(round(hi / MARKUP_STEP, 6) - EPS) * MARKUP_STEP, 4);
  while (metric(totalsAt(input, m)) < target - EPS && m < MAX_MARKUP) m = round(m + MARKUP_STEP, 4);
  return m;
}

export function planTarget(input: EngineInput, req: TargetRequest): TargetPlan {
  const currentMarkup = input.quotation.markupPercent ?? 0;
  const base = priceQuotation(input);
  const current = snapshot(currentMarkup, base.totals);
  const sources = base.items.filter((_, i) => input.items[i]!.included);
  const fixed = sources.filter((r) => r.markupSource !== 'QUOTATION').length;
  const plan = (over: Partial<TargetPlan>): TargetPlan => ({
    feasible: false,
    reason: null,
    current,
    proposed: current,
    requestedPricePerPerson: current.pricePerPerson,
    roundingAdded: 0,
    roundTo: req.roundTo ?? null,
    fixedItemCount: fixed,
    adjustableItemCount: sources.length - fixed,
    warnings: [],
    ...over,
  });
  if (sources.length === 0 || sources.length === fixed) return plan({ reason: 'NOTHING_TO_ADJUST' });

  // Markup đã giải sẵn khi đích là % lãi và không làm tròn: dùng thẳng, tránh sai số khi quy ra giá 2 số lẻ.
  let solved: number | null = null;
  let wanted: number;
  if (req.targetMarginPct !== undefined) {
    const m = minMarkupFor(input, (t) => t.marginPct, req.targetMarginPct);
    if (m === null) return plan({ reason: 'UNREACHABLE' });
    solved = m;
    wanted = totalsAt(input, m).pricePerPerson;
  } else if (req.targetPricePerPerson !== undefined) {
    wanted = req.targetPricePerPerson;
  } else {
    wanted = current.pricePerPerson;
  }
  const requested = req.roundTo ? roundUpTo(wanted, req.roundTo) : wanted;
  if (requested < totalsAt(input, 0).pricePerPerson - EPS)
    return plan({ reason: 'BELOW_COST', requestedPricePerPerson: requested });

  const markup =
    solved !== null && !req.roundTo ? solved : minMarkupFor(input, (t) => t.pricePerPerson, requested);
  if (markup === null) return plan({ reason: 'UNREACHABLE', requestedPricePerPerson: requested });
  const totals = totalsAt(input, markup);
  return plan({
    feasible: true,
    proposed: snapshot(markup, totals),
    requestedPricePerPerson: requested,
    roundingAdded: req.roundTo ? round(requested - wanted, 2) : 0,
    warnings: quotationWarnings(totals, withMarkup(input, markup)),
  });
}

// ---------------------------------------------------------------- Gợi ý ngưỡng

const WEEKDAYS = ['Chủ nhật', 'Thứ Hai', 'Thứ Ba', 'Thứ Tư', 'Thứ Năm', 'Thứ Sáu', 'Thứ Bảy'];
const MAX_ADD_GUESTS = 3;
const MAX_SHIFT_DAYS = 3;
const MAX_SUGGESTIONS = 6;

export interface SuggestionReason {
  ruleId: number;
  ruleName: string;
  kind: 'SURCHARGE' | 'DISCOUNT' | 'FOC';
  /** GAINED: quy tắc mới trúng sau thay đổi; LOST: quy tắc không còn trúng. */
  effect: 'GAINED' | 'LOST';
  /** "−5%", "+20%", "+10 USD", "FOC 15+1". */
  valueText: string;
}

export interface ThresholdSuggestion {
  kind: 'ADD_GUESTS' | 'SHIFT_DATE';
  title: string;
  detail: string;
  /** Giá trị header cần PATCH để áp dụng. */
  change: { payingGuestCount?: number; startDate?: string; endDate?: string };
  pricePerPerson: { from: number; to: number };
  /** Giá/khách giảm được do quy tắc (không tính phần "chia đều cho thêm khách"). */
  savingPerPerson: number;
  totalAmount: { from: number; to: number };
  reasons: SuggestionReason[];
}

const hitsOf = (items: { adjustments: AdjustmentResult[] }[]) => {
  const map = new Map<number, AdjustmentResult>();
  for (const item of items)
    for (const a of item.adjustments)
      if (a.isEnabled && a.kind !== 'MARKUP' && !map.has(a.ruleId)) map.set(a.ruleId, a);
  return map;
};

function valueText(a: AdjustmentResult, currency: string): string {
  if (a.kind === 'FOC')
    return a.focPaidQuantity && a.focFreeQuantity ? `FOC ${a.focPaidQuantity}+${a.focFreeQuantity}` : 'FOC';
  if (a.valueAmount === null || !a.valueMode) return '';
  const sign = a.valueAmount > 0 ? '+' : a.valueAmount < 0 ? '−' : '';
  return a.valueMode === 'PERCENT'
    ? `${sign}${Math.abs(a.valueAmount)}%`
    : `${sign}${Math.abs(a.valueAmount)} ${currency}`;
}

function reasonsBetween(
  before: Map<number, AdjustmentResult>,
  after: Map<number, AdjustmentResult>,
  currency: string,
): SuggestionReason[] {
  const toReason = (a: AdjustmentResult, effect: SuggestionReason['effect']): SuggestionReason => ({
    ruleId: a.ruleId,
    ruleName: a.ruleName,
    kind: a.kind as SuggestionReason['kind'],
    effect,
    valueText: valueText(a, currency),
  });
  return [
    ...[...after].filter(([id]) => !before.has(id)).map(([, a]) => toReason(a, 'GAINED')),
    ...[...before].filter(([id]) => !after.has(id)).map(([, a]) => toReason(a, 'LOST')),
  ];
}

/** Chỉ giữ thay đổi có lợi: quy tắc giảm/miễn phí mới trúng, hoặc phụ thu không còn trúng. */
const beneficial = (r: SuggestionReason) =>
  (r.effect === 'GAINED' && (r.kind === 'DISCOUNT' || r.kind === 'FOC')) ||
  (r.effect === 'LOST' && r.kind === 'SURCHARGE');

const reasonText = (r: SuggestionReason) => {
  const v = r.valueText ? ` (${r.valueText})` : '';
  if (r.effect === 'LOST') return `bỏ được ${r.ruleName}${v}`;
  return r.kind === 'FOC' ? `được ${r.ruleName}${v}` : `được ${r.ruleName}${v}`;
};

const fmtDate = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`;

/**
 * Thử thêm 1–3 khách và dời ngày đi ±1–3 ngày; báo thay đổi nhỏ nhất đạt được lợi ích rõ ràng
 * (quy tắc giảm giá/FOC mới trúng, phụ thu không còn trúng). Ước tính theo số lượng dịch vụ hiện có.
 */
export function suggestThresholds(input: EngineInput, today: string): ThresholdSuggestion[] {
  const q = input.quotation;
  const nights = Math.round((Date.parse(q.endDate) - Date.parse(q.startDate)) / 86_400_000);
  const base = priceQuotation(input);
  const baseHits = hitsOf(base.items.filter((_, i) => input.items[i]!.included));
  const baseTotal = base.totals.totalAmount;
  const basePerPerson = base.totals.pricePerPerson;
  const found = new Map<string, ThresholdSuggestion>();

  const consider = (s: ThresholdSuggestion) => {
    const key = `${s.kind}:${s.reasons
      .map((r) => `${r.ruleId}${r.effect}`)
      .sort()
      .join('|')}`;
    const prev = found.get(key);
    // Cùng một lợi ích: giữ thay đổi nhỏ hơn (đến trước vì duyệt theo mức tăng dần).
    if (!prev) found.set(key, s);
  };

  for (let k = 1; k <= MAX_ADD_GUESTS; k++) {
    const pax = q.payingGuestCount + k;
    const r = priceQuotation({ ...input, quotation: { ...q, payingGuestCount: pax } });
    const hits = hitsOf(r.items.filter((_, i) => input.items[i]!.included));
    const reasons = reasonsBetween(baseHits, hits, q.currencyCode).filter(beneficial);
    // Số lượng dịch vụ giữ nguyên nên chênh lệch tổng chỉ do quy tắc; chia theo số khách hiện tại.
    const saving = round((baseTotal - r.totals.totalAmount) / Math.max(q.payingGuestCount, 1), 2);
    if (!reasons.length || saving < 0.01) continue;
    consider({
      kind: 'ADD_GUESTS',
      title: `Thêm ${k} khách trả tiền (${q.payingGuestCount} → ${pax})`,
      detail: `${reasons.map(reasonText).join('; ')}.`.replace(/^./, (c) => c.toUpperCase()),
      change: { payingGuestCount: pax },
      pricePerPerson: { from: basePerPerson, to: round(basePerPerson - saving, 2) },
      savingPerPerson: saving,
      totalAmount: { from: baseTotal, to: r.totals.totalAmount },
      reasons,
    });
  }

  // Duyệt theo mức dời tăng dần (sớm/lùi xen kẽ) để cùng một lợi ích giữ thay đổi nhỏ nhất.
  for (let d = 1; d <= MAX_SHIFT_DAYS; d++) {
    for (const sign of [1, -1]) {
      const startDate = addDays(q.startDate, sign * d);
      if (startDate < today) continue;
      const endDate = addDays(startDate, nights);
      const r = priceQuotation({ ...input, quotation: { ...q, startDate, endDate } });
      const hits = hitsOf(r.items.filter((_, i) => input.items[i]!.included));
      const reasons = reasonsBetween(baseHits, hits, q.currencyCode).filter(beneficial);
      const saving = round(basePerPerson - r.totals.pricePerPerson, 2);
      if (!reasons.length || saving < 0.01) continue;
      consider({
        kind: 'SHIFT_DATE',
        title: `Dời ngày đi ${sign > 0 ? 'lùi' : 'sớm'} ${d} ngày sang ${WEEKDAYS[weekdayOf(startDate)]} ${fmtDate(startDate)}`,
        detail: `${reasons.map(reasonText).join('; ')}.`.replace(/^./, (c) => c.toUpperCase()),
        change: { startDate, endDate },
        pricePerPerson: { from: basePerPerson, to: r.totals.pricePerPerson },
        savingPerPerson: saving,
        totalAmount: { from: baseTotal, to: r.totals.totalAmount },
        reasons,
      });
    }
  }
  return [...found.values()].sort((a, b) => b.savingPerPerson - a.savingPerPerson).slice(0, MAX_SUGGESTIONS);
}
