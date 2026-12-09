import type { Executor } from '../../../db/database.js';
import { programSourceId } from '../../quotations/quotation-program.js';
import { toursRepository } from '../../tours/tours.repository.js';
import type { KnowledgeSource } from '../knowledge.types.js';
import { buildTourDayDoc } from './tour-day.builder.js';
import { tourDayRepository } from './tour-day.repository.js';
import { buildTripDoc, type TripDay } from './trip-doc.builder.js';
import { tripDocRepository as repo } from './trip-doc.repository.js';

async function loadDays(db: Executor, tourId: number) {
  const days = await toursRepository.days(db, tourId);
  const tripDays: TripDay[] = days.map((d) => ({
    dayNumber: d.dayNumber,
    title: d.title,
    description: d.description,
    areaNames: d.areaNames,
    administrativeAreaIds: d.administrativeAreaIds.map(Number),
    items: d.items.map((i) => ({
      description: i.description,
      serviceCategory: i.serviceCategory,
      meals: i.meals ?? [],
      roomTypeId: i.roomTypeId,
    })),
  }));
  const roomTypeIds = [
    ...new Set(tripDays.flatMap((d) => d.items.flatMap((i) => (i.roomTypeId ? [i.roomTypeId] : [])))),
  ];
  const hotels = (await repo.hotels(db, roomTypeIds)).map((h) => ({
    ...h,
    starTierIds: (h.starTierIds ?? []).map(Number),
  }));
  const raw = days.map((d) => ({
    dayNumber: d.dayNumber,
    items: d.items.map((i) => ({
      serviceCategory: i.serviceCategory,
      roomTypeId: i.roomTypeId,
      menuPackageId: i.menuPackageId,
      ticketTypeId: i.ticketTypeId,
      vehicleRouteId: i.vehicleRouteId,
    })),
  }));
  return { days: tripDays, hotels, raw };
}

/** Tour mẫu ACTIVE (không phải bản clone của báo giá) — kèm thống kê các lần chốt của chương trình nhân từ nó. */
export const tourTemplateSource: KnowledgeSource = {
  async build(db, id) {
    const tour = await repo.tour(db, id);
    if (!tour || tour.status !== 'ACTIVE' || tour.isProgram) return null;
    const [{ days, hotels }, confirmed] = await Promise.all([
      loadDays(db, id),
      repo.confirmed(db, { templateId: id }),
    ]);
    return buildTripDoc({ kind: 'TEMPLATE', tour, days, hotels, confirmed });
  },
  listIds: (db) => repo.templateIds(db),
};

/** BE-AIT-11: từng ngày của tour mẫu ACTIVE (source_id = id tour), cùng điều kiện với TOUR_TEMPLATE. */
export const tourDaySource: KnowledgeSource = {
  async build(db, id) {
    const tour = await repo.tour(db, id);
    if (!tour || tour.status !== 'ACTIVE' || tour.isProgram) return null;
    const { days, hotels, raw } = await loadDays(db, id);
    if (!days.length) return null;
    const items = raw.flatMap((d) => d.items);
    const pick = (k: 'roomTypeId' | 'menuPackageId' | 'ticketTypeId' | 'vehicleRouteId') => [
      ...new Set(items.flatMap((i) => (i[k] ? [Number(i[k])] : []))),
    ];
    const entities = await tourDayRepository.entities(db, {
      roomTypeIds: pick('roomTypeId'),
      menuPackageIds: pick('menuPackageId'),
      ticketTypeIds: pick('ticketTypeId'),
      vehicleRouteIds: pick('vehicleRouteId'),
    });
    return buildTourDayDoc({ tour, days, raw, hotels, entities });
  },
  listIds: (db) => repo.templateIds(db),
};

/** Chương trình (tour clone) của báo giá CONFIRMED; source_id = id báo giá. Giá chốt chỉ ở metadata. */
export const quotationProgramSource: KnowledgeSource = {
  async build(db, quotationId) {
    const [q] = await repo.confirmed(db, { quotationId });
    if (!q || q.status !== 'CONFIRMED') return null;
    const tour = await repo.tour(db, q.tourId);
    if (!tour) return null;
    const { days, hotels } = await loadDays(db, q.tourId);
    return buildTripDoc({
      kind: 'CONFIRMED_PROGRAM',
      tour,
      days,
      hotels,
      confirmed: [q],
      sourceTourId: programSourceId(q.tourCode),
      quotationId: q.id,
    });
  },
  listIds: (db) => repo.programIds(db),
};
