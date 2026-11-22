import type { EngineEvent, EngineItem, EngineSeason } from './types.js';

/** Ngày dạng YYYY-MM-DD, tính theo UTC để không lệch múi giờ. */
const toTime = (iso: string) => Date.parse(`${iso}T00:00:00Z`);
const DAY = 86_400_000;

export const addDays = (iso: string, n: number) => new Date(toTime(iso) + n * DAY).toISOString().slice(0, 10);
export const diffDays = (from: string, to: string) => Math.round((toTime(to) - toTime(from)) / DAY);
/** 0 = Chủ nhật … 6 = Thứ Bảy. */
export const weekdayOf = (iso: string) => new Date(toTime(iso)).getUTCDay();
export const within = (iso: string, from: string, to: string) => iso >= from && iso <= to;

/**
 * Ngày dùng của dòng (SPEC §6.2): khách sạn trải theo từng đêm liên tiếp; dịch vụ khác mọi lần
 * dùng ở cùng một ngày. Dòng chưa phân ngày → rỗng.
 */
export function serviceDatesOf(
  item: Pick<EngineItem, 'dayNumber' | 'serviceCategory' | 'occurrenceCount'>,
  startDate: string,
): string[] {
  if (item.dayNumber === null) return [];
  const first = addDays(startDate, item.dayNumber - 1);
  if (item.serviceCategory !== 'ACCOMMODATION') return [first];
  const nights = Math.max(1, Math.ceil(item.occurrenceCount));
  return Array.from({ length: nights }, (_, i) => addDays(first, i));
}

/** Mùa của ngày: mùa đang dùng chứa ngày đó, ưu tiên cao nhất (bằng nhau → id nhỏ). */
export function seasonIdFor(seasons: EngineSeason[], date: string): number | null {
  const hit = seasons
    .filter((s) => !s.disabled && within(date, s.startDate, s.endDate))
    .sort((a, b) => b.priority - a.priority || a.id - b.id)[0];
  return hit?.id ?? null;
}

export const eventCodesOn = (events: EngineEvent[], date: string) =>
  events.filter((e) => !e.disabled && e.ranges.some((r) => within(date, r.from, r.to))).map((e) => e.code);
