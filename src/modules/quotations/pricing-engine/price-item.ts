import { deriveConversionRate, round } from '../quotation-pricing.js';
import { serviceDatesOf } from './calendar.js';
import { matchRules, pickOne, sourceOf, type RuleHit } from './rule-selection.js';
import type {
  AdjustmentKind,
  AdjustmentResult,
  EngineInput,
  EngineItem,
  ItemResult,
  PricingWarning,
  RuleDecision,
} from './types.js';

const ON: RuleDecision = { isEnabled: true, disabledReason: null, decidedBy: null, decidedAt: null };

/** FOC "15+1": cứ 16 đơn vị có 1 miễn phí. */
export const focQuantityOf = (quantity: number, policy: { paid: number; free: number } | null) =>
  policy ? Math.floor(quantity / (policy.paid + policy.free)) * policy.free : 0;

/**
 * Tính một dòng báo giá theo quy tắc (SPEC §6.1–6.5). Hàm thuần: không đổi đầu vào.
 * Phụ thu/giảm giá cộng dồn trên giá vốn gốc; FOC và MARKUP chỉ áp một quy tắc.
 */
export function priceItem(item: EngineItem, input: EngineInput): ItemResult {
  const q = input.quotation;
  const base = item.baseCostUnitPrice;
  const warnings: PricingWarning[] = [];
  const adjustments: AdjustmentResult[] = [];
  const isService = item.itemType === 'SERVICE';
  const dates = isService ? serviceDatesOf(item, q.startDate) : [];
  if (isService && dates.length === 0)
    warnings.push({
      code: 'ITEM_WITHOUT_DATE',
      itemId: item.id,
      message: 'Dòng chưa phân ngày: chưa xét quy tắc giá',
    });

  // Dòng giá thủ công chỉ nhận markup: giá NCC xác nhận đã gồm phụ thu/giảm giá/FOC (SPEC §10 Q4).
  const fromRepository = item.priceSource === 'REPOSITORY';
  const hits = dates.length
    ? matchRules(item, dates, input).filter((h) => fromRepository || h.rule.kind === 'MARKUP')
    : [];
  const occ = item.occurrenceCount;
  // Khách sạn: tỉ lệ số đêm khớp; dịch vụ khác: mọi lần dùng ở cùng ngày.
  const hitOccurrences = (h: RuleHit) =>
    item.serviceCategory === 'ACCOMMODATION' ? (h.dates.length * occ) / dates.length : occ;
  const decisionOf = (ruleId: number) => item.decisions.get(ruleId) ?? ON;
  const record = (h: RuleHit, kind: AdjustmentKind, fields: Partial<AdjustmentResult>) => {
    const decision = decisionOf(h.rule.id);
    const a: AdjustmentResult = {
      ruleId: h.rule.id,
      ruleCode: h.rule.code,
      ruleName: h.rule.name,
      kind,
      source: sourceOf(h.rule),
      valueMode: h.rule.value?.mode ?? null,
      valueAmount: h.rule.value?.amount ?? null,
      valueCurrency: h.rule.value?.currency ?? null,
      focPaidQuantity: null,
      focFreeQuantity: null,
      serviceDates: h.dates,
      hitOccurrences: round(hitOccurrences(h), 2),
      unitDelta: null,
      totalDelta: null,
      focQuantity: null,
      isEnabled: decision.isEnabled,
      disabledReason: decision.disabledReason,
      decidedBy: decision.decidedBy,
      decidedAt: decision.decidedAt,
      ...fields,
    };
    adjustments.push(a);
    return a;
  };

  // 1. FOC NCC: ô giá ghi FOC thì theo ô; không thì theo một quy tắc FOC (nếu đang bật).
  let supplierFocQuantity = item.supplierFocQuantity;
  let costQuantity = item.costQuantity;
  let focSource: ItemResult['focSource'] = 'MANUAL';
  if (isService && item.focMode === 'AUTO') {
    let policy = item.priceFocPolicy;
    focSource = policy ? 'PRICE' : 'NONE';
    const focHit = policy
      ? undefined
      : pickOne(hits.filter((h) => h.rule.kind === 'FOC' && h.rule.focPolicy));
    if (focHit) {
      const rulePolicy = focHit.rule.focPolicy!;
      const a = record(focHit, 'FOC', {
        valueMode: null,
        valueAmount: null,
        valueCurrency: null,
        focPaidQuantity: rulePolicy.paid,
        focFreeQuantity: rulePolicy.free,
        focQuantity: focQuantityOf(item.quantity, rulePolicy),
      });
      if (a.isEnabled) {
        policy = rulePolicy;
        focSource = 'RULE';
      }
    }
    supplierFocQuantity = focQuantityOf(item.quantity, policy);
    costQuantity = Math.max(item.quantity - supplierFocQuantity, 0);
  }
  // Tuỳ chọn của báo giá: lợi ích FOC NCC chuyển cho khách → trừ cả vào SL tính bán.
  // Tắt: giữ SL tính bán đang lưu (có thể đã sửa tay); service đặt lại = SL khi vừa tắt.
  const saleQuantity =
    isService && q.supplierFocToCustomer
      ? Math.max(item.quantity - supplierFocQuantity, 0)
      : item.saleQuantity;

  // 2. Phụ thu / giảm giá: cộng dồn, mỗi quy tắc tính trên giá vốn gốc; bình quân theo số lần dùng.
  let deltaPerOccurrence = 0;
  for (const h of hits.filter(
    (x) => (x.rule.kind === 'SURCHARGE' || x.rule.kind === 'DISCOUNT') && x.rule.value,
  )) {
    const v = h.rule.value!;
    const rate = v.mode === 'PERCENT' ? 1 : deriveConversionRate(v.currency ?? q.currencyCode, q);
    if (rate === null) {
      warnings.push({
        code: 'RULE_CURRENCY_UNCONVERTIBLE',
        itemId: item.id,
        ruleId: h.rule.id,
        message: `Không quy đổi được ${v.currency} → ${q.currencyCode} cho quy tắc ${h.rule.code}: bỏ qua quy tắc`,
      });
      continue;
    }
    const unitDelta = round(v.mode === 'PERCENT' ? (base * v.amount) / 100 : v.amount * rate, 6);
    const ho = hitOccurrences(h);
    const a = record(h, h.rule.kind as AdjustmentKind, {
      unitDelta,
      totalDelta: round(unitDelta * costQuantity * ho, 2),
    });
    if (a.isEnabled && occ > 0) deltaPerOccurrence += (unitDelta * ho) / occ;
  }
  let costUnitPrice = round(base + deltaPerOccurrence, 6);
  if (costUnitPrice < 0) {
    warnings.push({
      code: 'NEGATIVE_COST_CLAMPED',
      itemId: item.id,
      message: 'Giảm giá làm giá vốn âm: giá vốn tính bằng 0',
    });
    costUnitPrice = 0;
  }

  // 3. Markup: một quy tắc MARKUP đang bật thắng markup của báo giá (SPEC §10 Q2).
  let markup = q.markupPercent ?? 0;
  let markupSource: ItemResult['markupSource'] = 'QUOTATION';
  let markupRuleId: number | null = null;
  const markupHit = pickOne(hits.filter((h) => h.rule.kind === 'MARKUP' && h.rule.value));
  if (markupHit && record(markupHit, 'MARKUP', {}).isEnabled) {
    markup = markupHit.rule.value!.amount;
    markupSource = 'RULE';
    markupRuleId = markupHit.rule.id;
  }
  const manual = !isService || item.salePriceMode === 'MANUAL';
  const unitPrice = manual ? item.unitPrice : round(costUnitPrice * (1 + markup / 100), 6);
  if (isService && manual && unitPrice < costUnitPrice)
    warnings.push({ code: 'SALE_BELOW_COST', itemId: item.id, message: 'Giá bán nhập tay thấp hơn giá vốn' });

  // E1-06 / Q05: phụ thu phòng đơn của dòng lưu trú = số phòng đơn × số đêm × đơn giá.
  // NET từ ô giá; bán = NET × (1 + markup chung của báo giá), áp một lần — không theo markup dòng.
  // Sale nhập tay tổng phụ thu của dòng → thay số tự tính (không nhân phòng/đêm, không markup); vốn vẫn tự tính.
  const isLodging = isService && item.serviceCategory === 'ACCOMMODATION';
  const singles = isLodging ? (item.singleRoomCount ?? 0) : 0;
  const singleSupplementCost = singles > 0 ? round(item.singleSupplementPerNight ?? 0, 6) : 0;
  const singleSupplementPrice = round(singleSupplementCost * (1 + (q.markupPercent ?? 0) / 100), 6);
  const singleOverride = isLodging ? (item.singleSupplementOverride ?? null) : null;

  // 4. Số đêm tối thiểu: chỉ cảnh báo.
  for (const h of hits.filter((x) => x.rule.kind === 'MIN_STAY' && x.rule.minNights)) {
    if (occ < h.rule.minNights!)
      warnings.push({
        code: 'MIN_STAY_NOT_MET',
        itemId: item.id,
        ruleId: h.rule.id,
        message: `${h.rule.name}: cần ở tối thiểu ${h.rule.minNights} đêm`,
        data: { minNights: h.rule.minNights!, nights: occ },
      });
  }

  return {
    itemId: item.id,
    evaluated: isService && dates.length > 0,
    serviceDates: dates,
    supplierFocQuantity,
    costQuantity,
    saleQuantity,
    singleSupplementCost,
    singleSupplementPrice,
    singleSupplementCostTotal: round(singles * occ * singleSupplementCost, 2),
    singleSupplementTotal:
      singleOverride !== null ? round(singleOverride, 2) : round(singles * occ * singleSupplementPrice, 2),
    focSource,
    adjustments,
    baseCostUnitPrice: base,
    costUnitPrice: isService ? costUnitPrice : base,
    markupPercent: manual ? null : markup,
    markupSource: manual ? 'MANUAL' : markupSource,
    markupRuleId: manual ? null : markupRuleId,
    salePriceMode: item.salePriceMode,
    unitPrice,
    costTotalAmount: round(costQuantity * occ * (isService ? costUnitPrice : base), 2),
    totalAmount: round(saleQuantity * occ * unitPrice, 2),
    warnings,
  };
}
