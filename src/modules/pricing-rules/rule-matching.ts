import type { RuleDto } from './pricing-rules.schemas.js';
import { conditionMatches, type RuleCondition as Condition, type RuleFacts } from './rule-conditions.js';

/** Ngữ cảnh một bảng giá để xét quy tắc (spec quy-tac-gia §6). */
export interface SheetContext {
  supplierId: number;
  /** Hạng sao của KS thuộc NCC (một NCC có thể có nhiều KS). */
  starTierIds: number[];
  seasonId: number;
  regionId: number | null;
  /** Phân khúc có ít nhất một ô giá. */
  segmentIds: number[];
}

export interface MatchedRule {
  rule: RuleDto;
  source: 'SUPPLIER' | 'GENERAL';
  /** Phân khúc của bảng giá mà quy tắc tác động. */
  segmentIds: number[];
  /** Điều kiện chỉ xét được khi làm báo giá (thứ, cỡ đoàn, số đêm…) — hiển thị "Khi: …". */
  pendingConditions: Condition[];
}

const SCOPE = new Set(['star_tier', 'season', 'region', 'segment']);
const ids = (c: Condition) => (c.values ?? []).map(Number);

/**
 * Xét phạm vi của một quy tắc với bảng giá. Trả về phân khúc bị tác động, hoặc `null` nếu không áp.
 * Trạng thái, loại dịch vụ, NCC, hiệu lực đã được lọc ở truy vấn ứng viên.
 */
function scopeSegments(rule: RuleDto, ctx: SheetContext): number[] | null {
  // Bảng giá chỉ biết phạm vi (hạng sao, mùa, khu vực); phân khúc là danh sách nên xét riêng bên dưới.
  const facts: RuleFacts = { starTierIds: ctx.starTierIds, seasonId: ctx.seasonId, regionId: ctx.regionId };
  let segments = ctx.segmentIds;
  for (const c of rule.conditions) {
    if (c.attribute !== 'segment' && SCOPE.has(c.attribute) && conditionMatches(c, facts) === false)
      return null;
    if (c.attribute === 'segment') {
      const wanted = ids(c);
      segments = segments.filter((id) => wanted.includes(id));
      // Quy tắc chỉ cho phân khúc mà bảng giá không có giá → không áp.
      if (segments.length === 0) return null;
    }
  }
  return segments;
}

/**
 * Quy tắc áp cho bảng giá: riêng NCC trước, sau đó quy tắc chung; trong nhóm theo mã.
 * Quy tắc chung (của BBK) luôn **cộng dồn** với quy tắc riêng của khách sạn — không thay thế nhau
 * (chốt với BA 26/10/2026, spec §9.7). Bỏ/thêm quy tắc theo từng đoàn là việc của màn Báo giá.
 */
export function matchRulesForSheet(ctx: SheetContext, candidates: RuleDto[]): MatchedRule[] {
  const matched: MatchedRule[] = [];
  for (const rule of candidates) {
    const segmentIds = scopeSegments(rule, ctx);
    if (!segmentIds) continue;
    matched.push({
      rule,
      source: rule.supplierId === null ? 'GENERAL' : 'SUPPLIER',
      segmentIds,
      pendingConditions: rule.conditions.filter((c) => !SCOPE.has(c.attribute)),
    });
  }
  return matched.sort((a, b) =>
    a.source === b.source ? a.rule.code.localeCompare(b.rule.code) : a.source === 'SUPPLIER' ? -1 : 1,
  );
}
