import type { Executor } from '../../../db/database.js';
import { programSourceId } from '../../quotations/quotation-program.js';
import { toursRepository } from '../../tours/tours.repository.js';
import type { KnowledgeSource } from '../knowledge.types.js';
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
  return { days: tripDays, hotels };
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
