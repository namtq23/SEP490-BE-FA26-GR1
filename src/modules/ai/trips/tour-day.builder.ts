import type { SourceDoc } from '../knowledge.types.js';
import { buildTripDoc, type TripDay, type TripHotel } from './trip-doc.builder.js';

/** Dịch vụ thô của một ngày mẫu (id để map ra thực thể). */
export interface TourDayRaw {
  dayNumber: number;
  items: {
    serviceCategory: string | null;
    roomTypeId: number | null;
    menuPackageId: number | null;
    ticketTypeId: number | null;
    vehicleRouteId: number | null;
  }[];
}
export interface TourDayEntities {
  hotelOf: Map<number, number>;
  restaurantOf: Map<number, number>;
  attractionOf: Map<number, number>;
  hoursOf: Map<number, number | null>;
}
const ids = (xs: (number | null | undefined)[]) => [...new Set(xs.filter((x): x is number => !!x))];

/**
 * BE-AIT-11 (§9.6): mỗi ngày của tour mẫu ACTIVE là một phần riêng (một đoạn), metadata của ngày để
 * lọc theo khu vực và gợi ý cấu trúc khi COMPOSE. Văn bản không có giá hay tên đối tác (như tài liệu chuyến).
 */
export function buildTourDayDoc(input: {
  tour: { id: number; name: string; durationDays: number; description: string | null };
  days: TripDay[];
  raw: TourDayRaw[];
  hotels: TripHotel[];
  entities: TourDayEntities;
}): SourceDoc {
  const { tour, entities: e } = input;
  const sections = [...input.days]
    .sort((a, b) => a.dayNumber - b.dayNumber)
    .map((day) => {
      const raw = input.raw.find((r) => r.dayNumber === day.dayNumber)?.items ?? [];
      const doc = buildTripDoc({
        kind: 'TEMPLATE',
        tour: { ...tour, description: null },
        days: [day],
        hotels: input.hotels,
        confirmed: [],
      });
      const routes = raw.flatMap((i) => (i.vehicleRouteId ? [i.vehicleRouteId] : []));
      const hours = routes.map((r) => e.hoursOf.get(r) ?? null);
      const hotelIds = ids(raw.map((i) => (i.roomTypeId ? e.hotelOf.get(i.roomTypeId) : null)));
      return {
        text: doc.sections[0]!.text,
        metadata: {
          dayNumber: day.dayNumber,
          areaIds: day.administrativeAreaIds,
          overnightAreaId:
            day.dayNumber < tour.durationDays && hotelIds.length
              ? (day.administrativeAreaIds.at(-1) ?? null)
              : null,
          attractionIds: ids(raw.map((i) => (i.ticketTypeId ? e.attractionOf.get(i.ticketTypeId) : null))),
          restaurantIds: ids(raw.map((i) => (i.menuPackageId ? e.restaurantOf.get(i.menuPackageId) : null))),
          hotelId: hotelIds[0] ?? null,
          driveHours: hours.some((h) => h === null) ? null : hours.reduce<number>((s, h) => s + (h ?? 0), 0),
        },
      };
    });
  return {
    title: `[Ngày mẫu] ${tour.name.replace(/\s+/g, ' ').trim()}`,
    metadata: { kind: 'TOUR_DAY', tourId: tour.id, days: tour.durationDays },
    sections,
  };
}
