import type { SourceDoc } from '../knowledge.types.js';

export interface TripDay {
  dayNumber: number;
  title: string | null;
  description: string | null;
  areaNames: string[];
  administrativeAreaIds: number[];
  items: {
    description: string;
    serviceCategory: string | null;
    meals: string[];
    roomTypeId: number | null;
  }[];
}

export interface TripHotel {
  roomTypeId: number;
  name: string;
  starRating: number | null;
  starTierIds: number[];
}

export interface ConfirmedQuote {
  marketSegmentId: number;
  marketName: string;
  confirmedAt: string | Date | null;
  pricePerPerson: number | string | null;
  currencyCode: string;
}

export interface TripDocInput {
  kind: 'TEMPLATE' | 'CONFIRMED_PROGRAM';
  tour: { id: number; name: string; durationDays: number; description: string | null };
  days: TripDay[];
  hotels: TripHotel[];
  /** Báo giá đã chốt liên quan (mới nhất trước). Giá chỉ vào metadata để xếp hạng, không vào văn bản. */
  confirmed: ConfirmedQuote[];
  sourceTourId?: number | null;
  quotationId?: number;
}

const MEAL_LABEL: Record<string, string> = { B: 'S', L: 'T', D: 'Tối' };
const iso = (v: string | Date | null) => (v instanceof Date ? v.toISOString() : v);
const clean = (s: string | null | undefined) => (s ?? '').replace(/\s+/g, ' ').trim();

/**
 * Tài liệu chuyến để nhúng (spec BE-AIR §6.2): tiêu đề, số ngày/đêm, thị trường đã chốt, từng ngày
 * (khu vực, bữa, KS, dịch vụ) và mô tả. KHÔNG chứa giá hay tên đối tác (quyết định Q6).
 */
export function buildTripDoc(input: TripDocInput): SourceDoc {
  const { tour, days, hotels, confirmed } = input;
  const nights = Math.max(0, tour.durationDays - 1);
  const hotelOf = new Map(hotels.map((h) => [h.roomTypeId, h]));

  const markets = new Map<number, { name: string; count: number; last: string | null }>();
  for (const q of confirmed) {
    const m = markets.get(q.marketSegmentId) ?? { name: q.marketName, count: 0, last: null };
    m.count++;
    const at = iso(q.confirmedAt);
    if (at && (!m.last || at > m.last)) m.last = at;
    markets.set(q.marketSegmentId, m);
  }
  const marketText = [...markets.values()].map((m) => `${m.name} (chốt ${m.count} lần)`).join(', ');
  const label = input.kind === 'TEMPLATE' ? '[Tour]' : '[Chương trình đã chốt]';
  const header = [`${label} ${clean(tour.name)}`, `${tour.durationDays} ngày ${nights} đêm`];
  if (marketText) header.push(`Thị trường: ${marketText}`);

  const lines = [header.join(' | ')];
  const sorted = [...days].sort((a, b) => a.dayNumber - b.dayNumber);
  for (const day of sorted) {
    const parts = [`Ngày ${day.dayNumber}`];
    if (clean(day.title)) parts.push(clean(day.title));
    if (day.areaNames.length) parts.push(`khu vực ${day.areaNames.join(', ')}`);
    const meals = [...new Set(day.items.flatMap((i) => i.meals))]
      .sort((a, b) => 'BLD'.indexOf(a) - 'BLD'.indexOf(b))
      .map((m) => MEAL_LABEL[m] ?? m);
    if (meals.length) parts.push(`bữa ${meals.join(', ')}`);
    const stays = day.items.filter((i) => i.serviceCategory === 'ACCOMMODATION');
    for (const s of stays) {
      const h = s.roomTypeId ? hotelOf.get(s.roomTypeId) : undefined;
      parts.push(
        h ? `KS ${h.starRating ? `${h.starRating}★ ` : ''}${clean(h.name)}` : `nghỉ ${clean(s.description)}`,
      );
    }
    if (stays.length && day.areaNames.length) parts.push(`nghỉ đêm ${day.areaNames.at(-1)}`);
    lines.push(parts.join(' · '));
    const services = day.items
      .filter((i) => i.serviceCategory !== 'ACCOMMODATION' && i.serviceCategory !== 'VISA')
      .map((i) => clean(i.description))
      .filter(Boolean);
    if (services.length) lines.push(`  Dịch vụ: ${services.join('; ')}`);
    if (clean(day.description)) lines.push(`  ${clean(day.description)}`);
  }
  if (clean(tour.description)) lines.push(`Mô tả: ${clean(tour.description)}`);

  const latest = confirmed.find((q) => q.pricePerPerson !== null && q.currencyCode === 'USD');
  const lastConfirmedAt =
    [...markets.values()]
      .map((m) => m.last)
      .filter((v): v is string => !!v)
      .sort()
      .at(-1) ?? null;
  return {
    title: `${label} ${clean(tour.name)}`,
    sections: [{ text: lines.join('\n') }],
    metadata: {
      kind: input.kind,
      tourId: tour.id,
      ...(input.sourceTourId !== undefined && { sourceTourId: input.sourceTourId }),
      ...(input.quotationId !== undefined && { quotationId: input.quotationId }),
      days: tour.durationDays,
      nights,
      areaIds: [...new Set(days.flatMap((d) => d.administrativeAreaIds))],
      starTierIds: [...new Set(hotels.flatMap((h) => h.starTierIds.map(Number)))],
      marketSegmentIds: [...markets.keys()],
      markets: Object.fromEntries(
        [...markets].map(([id, m]) => [id, { count: m.count, lastConfirmedAt: m.last }]),
      ),
      confirmedCount: confirmed.length,
      lastConfirmedAt,
      pricePerPersonUsd: latest ? Number(latest.pricePerPerson) : null,
    },
  };
}
