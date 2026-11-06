import type { RuleDto } from '../pricing-rules/pricing-rules.schemas.js';
import type { MatchedRule } from '../pricing-rules/rule-matching.js';

/** No fixed customer market: market/booking conditions remain conditional, not assumed satisfied. */
export function matchAttractionRules(
  ctx: {
    supplierId: number;
    countryId: number | null;
    seasonId: number | null;
    overlappingSeasonIds: number[];
    /** Loại dịch vụ của quy tắc; mặc định cảnh điểm (visa dùng chung bộ khớp này). */
    category?: 'ATTRACTION' | 'VISA';
  },
  candidates: RuleDto[],
): MatchedRule[] {
  const matched: MatchedRule[] = [];
  for (const rule of candidates) {
    if (
      rule.status !== 'ACTIVE' ||
      !rule.serviceCategories.includes(ctx.category ?? 'ATTRACTION') ||
      (rule.supplierId !== null && rule.supplierId !== ctx.supplierId)
    )
      continue;
    let applies = true;
    for (const condition of rule.conditions) {
      const ids = (condition.values ?? []).map(Number);
      if (condition.attribute === 'star_tier') applies = false;
      if (condition.attribute === 'region' && (ctx.countryId === null || !ids.includes(ctx.countryId)))
        applies = false;
      if (
        condition.attribute === 'season' &&
        !(ctx.seasonId === null
          ? ids.some((id) => ctx.overlappingSeasonIds.includes(id))
          : ids.includes(ctx.seasonId))
      )
        applies = false;
    }
    if (!applies) continue;
    matched.push({
      rule,
      source: rule.supplierId === null ? 'GENERAL' : 'SUPPLIER',
      segmentIds: [],
      pendingConditions: rule.conditions.filter(
        (c) => c.attribute !== 'region' && (c.attribute !== 'season' || ctx.seasonId === null),
      ),
    });
  }
  return matched.sort((a, b) =>
    a.source === b.source ? a.rule.code.localeCompare(b.rule.code) : a.source === 'SUPPLIER' ? -1 : 1,
  );
}
