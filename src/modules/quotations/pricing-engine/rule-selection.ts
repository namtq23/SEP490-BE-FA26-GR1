import { allConditionsMatch, type RuleFacts } from '../../pricing-rules/rule-conditions.js';
import { diffDays, eventCodesOn, seasonIdFor, weekdayOf, within } from './calendar.js';
import type { EngineInput, EngineItem, EngineRule } from './types.js';

/** Quy tắc khớp một dòng, kèm các ngày dùng mà nó khớp. */
export interface RuleHit {
  rule: EngineRule;
  dates: string[];
}

/** Dữ kiện của một ngày dùng (SPEC §6.3). */
export function factsFor(item: EngineItem, date: string, input: EngineInput): RuleFacts {
  const q = input.quotation;
  return {
    starTierIds: item.starTierIds,
    segmentId: q.marketSegmentId,
    seasonId: seasonIdFor(input.seasons, date),
    regionId: item.regionId,
    weekday: weekdayOf(date),
    groupSize: q.payingGuestCount + q.focGuestCount,
    nights: diffDays(q.startDate, q.endDate),
    daysBefore: diffDays(q.pricingDate, date),
    eventCodes: eventCodesOn(input.events, date),
  };
}

/** Ứng viên ở một ngày: đang áp dụng, còn hiệu lực, đúng loại dịch vụ, chung hoặc riêng đúng NCC. */
function isCandidate(rule: EngineRule, item: EngineItem, date: string): boolean {
  return (
    rule.status === 'ACTIVE' &&
    within(date, rule.validFrom, rule.validTo) &&
    item.serviceCategory !== null &&
    rule.serviceCategories.includes(item.serviceCategory as never) &&
    (rule.supplierId === null || rule.supplierId === item.supplierId)
  );
}

/** Quy tắc khớp ở ít nhất một ngày dùng; thứ tự: riêng NCC trước, rồi theo mã. */
export function matchRules(item: EngineItem, dates: string[], input: EngineInput): RuleHit[] {
  const factsByDate = new Map(dates.map((d) => [d, factsFor(item, d, input)]));
  const hits: RuleHit[] = [];
  for (const rule of input.rules) {
    const hitDates = dates.filter(
      (d) => isCandidate(rule, item, d) && allConditionsMatch(rule.conditions, factsByDate.get(d)!),
    );
    if (hitDates.length) hits.push({ rule, dates: hitDates });
  }
  return hits.sort(
    (a, b) =>
      Number(a.rule.supplierId === null) - Number(b.rule.supplierId === null) ||
      a.rule.code.localeCompare(b.rule.code),
  );
}

/**
 * Chọn một quy tắc khi chỉ được áp một (FOC, MARKUP — SPEC §6.4): riêng NCC trước, rồi quy tắc
 * nhiều điều kiện hơn (cụ thể hơn), rồi mã nhỏ hơn.
 */
export function pickOne(hits: RuleHit[]): RuleHit | undefined {
  return [...hits].sort(
    (a, b) =>
      Number(a.rule.supplierId === null) - Number(b.rule.supplierId === null) ||
      b.rule.conditions.length - a.rule.conditions.length ||
      a.rule.code.localeCompare(b.rule.code),
  )[0];
}

export const sourceOf = (rule: EngineRule) => (rule.supplierId === null ? 'GENERAL' : 'SUPPLIER');
