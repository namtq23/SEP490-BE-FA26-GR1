import type { RuleDto } from './pricing-rules.schemas.js';

type Condition = RuleDto['conditions'][number];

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
  /** Quy tắc chung bị quy tắc riêng NCC cùng loại thay thế trên mọi phân khúc của nó. */
  overridden: boolean;
}

const SCOPE = new Set(['star_tier', 'season', 'region', 'segment']);
const ids = (c: Condition) => (c.values ?? []).map(Number);

/**
 * Xét phạm vi của một quy tắc với bảng giá. Trả về phân khúc bị tác động, hoặc `null` nếu không áp.
 * Trạng thái, loại dịch vụ, NCC, hiệu lực đã được lọc ở truy vấn ứng viên.
 */
function scopeSegments(rule: RuleDto, ctx: SheetContext): number[] | null {
  let segments = ctx.segmentIds;
  for (const c of rule.conditions) {
    if (c.attribute === 'star_tier' && !ids(c).some((id) => ctx.starTierIds.includes(id))) return null;
    if (c.attribute === 'season' && !ids(c).includes(ctx.seasonId)) return null;
    if (c.attribute === 'region' && (ctx.regionId === null || !ids(c).includes(ctx.regionId))) return null;
    if (c.attribute === 'segment') {
      const wanted = ids(c);
      segments = segments.filter((id) => wanted.includes(id));
      // Quy tắc chỉ cho phân khúc mà bảng giá không có giá → không áp.
      if (segments.length === 0) return null;
    }
  }
  return segments;
}

/** Quy tắc áp cho bảng giá: riêng NCC trước, sau đó quy tắc chung; trong nhóm theo mã. */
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
      overridden: false,
    });
  }
  const supplierRules = matched.filter((m) => m.source === 'SUPPLIER');
  for (const m of matched) {
    if (m.source !== 'GENERAL') continue;
    const covered = new Set(
      supplierRules.filter((s) => s.rule.kind === m.rule.kind).flatMap((s) => s.segmentIds),
    );
    m.overridden = m.segmentIds.length > 0 && m.segmentIds.every((id) => covered.has(id));
  }
  return matched.sort((a, b) =>
    a.source === b.source ? a.rule.code.localeCompare(b.rule.code) : a.source === 'SUPPLIER' ? -1 : 1,
  );
}
