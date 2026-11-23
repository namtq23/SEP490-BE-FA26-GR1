import type { RuleDto } from './pricing-rules.schemas.js';

export type RuleCondition = RuleDto['conditions'][number];

/**
 * Dữ kiện để xét điều kiện quy tắc (spec quy-tac-gia §6, BE-RUL SPEC §6.3). Trường để trống
 * (`undefined`) = ngữ cảnh chưa biết thuộc tính đó (vd bảng giá chưa biết thứ trong tuần).
 * `null` = biết là không có (vd NCC chưa ghi khu vực) → điều kiện không khớp.
 */
export interface RuleFacts {
  /** Hạng sao của KS (bảng giá: mọi KS của NCC; báo giá: KS của dòng). */
  starTierIds?: number[];
  segmentId?: number;
  seasonId?: number | null;
  /** Khu vực/quốc gia; với dịch vụ xe là vùng miền. */
  regionId?: number | null;
  /** 0 = Chủ nhật … 6 = Thứ Bảy. Khách sạn: thứ của ngày bắt đầu đêm. */
  weekday?: number;
  /** pax + FOC đoàn. */
  groupSize?: number;
  /** Số đêm của tour. */
  nights?: number;
  /** Ngày dùng − ngày tính giá. */
  daysBefore?: number;
  /** Mã sự kiện (vd 'tet') có khoảng ngày chứa ngày dùng. */
  eventCodes?: string[];
}

const ids = (c: RuleCondition) => (c.values ?? []).map(Number);

function compareNumber(c: RuleCondition, n: number): boolean {
  switch (c.operator) {
    case 'gte':
      return n >= (c.value ?? Number.NEGATIVE_INFINITY);
    case 'lte':
      return n <= (c.value ?? Number.POSITIVE_INFINITY);
    case 'between':
      return n >= (c.value ?? Number.NEGATIVE_INFINITY) && n <= (c.max ?? Number.POSITIVE_INFINITY);
    default:
      return false;
  }
}

const numeric = (c: RuleCondition, n: number | undefined) =>
  n === undefined ? undefined : compareNumber(c, n);
const inList = (c: RuleCondition, id: number | null | undefined) =>
  id === undefined ? undefined : id !== null && ids(c).includes(id);

/** `true`/`false` khi xét được; `undefined` khi dữ kiện chưa có trong ngữ cảnh. */
export function conditionMatches(c: RuleCondition, f: RuleFacts): boolean | undefined {
  switch (c.attribute) {
    case 'star_tier':
      return f.starTierIds === undefined ? undefined : ids(c).some((id) => f.starTierIds!.includes(id));
    case 'segment':
      return inList(c, f.segmentId);
    case 'season':
      return inList(c, f.seasonId);
    case 'region':
      return inList(c, f.regionId);
    case 'weekday':
      return f.weekday === undefined ? undefined : (c.values ?? []).includes(String(f.weekday));
    case 'event':
      return f.eventCodes === undefined ? undefined : f.eventCodes.some((code) => c.values?.includes(code));
    case 'group_size':
      return numeric(c, f.groupSize);
    case 'nights':
      return numeric(c, f.nights);
    case 'days_before':
      return numeric(c, f.daysBefore);
    default:
      return undefined;
  }
}

/** Mọi điều kiện đều khớp (AND). Điều kiện chưa xét được coi là không khớp. */
export const allConditionsMatch = (conditions: RuleCondition[], f: RuleFacts) =>
  conditions.every((c) => conditionMatches(c, f) === true);
