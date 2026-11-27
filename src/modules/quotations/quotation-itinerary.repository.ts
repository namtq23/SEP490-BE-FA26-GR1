import { randomUUID } from 'node:crypto';
import type { Executor } from '../../db/database.js';
import { BusinessRuleError } from '../../shared/errors/index.js';
import { normalizeMeals } from '../tours/tour-meals.js';
import type { ResourceInput } from '../tours/tour-resources.repository.js';
import { quotationSource } from './quotation-source.repository.js';

/** Copy on write: editing a draft must not alter another quotation/version's itinerary. */
async function privateTour(db: Executor, quotationId: number) {
  const q = await db
    .selectFrom('quotation')
    .selectAll()
    .where('id', '=', quotationId)
    .executeTakeFirstOrThrow();
  const other = await db
    .selectFrom('quotation')
    .select('id')
    .where('tourId', '=', q.tourId)
    .where('id', '<>', quotationId)
    .executeTakeFirst();
  if (!other) return q.tourId;
  throw new BusinessRuleError(
    'Lịch trình đang dùng chung với báo giá khác. Hãy tạo bản sửa mới để chỉnh sửa riêng.',
  );
}

export async function cloneQuotationTour(db: Executor, tourId: number, actorId: number) {
  const tour = await db.selectFrom('tour').selectAll().where('id', '=', tourId).executeTakeFirstOrThrow();
  const copy = await db
    .insertInto('tour')
    .values({
      code: /^QG-\d+-/.test(tour.code)
        ? `${/^QG-\d+-/.exec(tour.code)![0]}${randomUUID().slice(0, 12)}`
        : `QUO-V-${randomUUID().slice(0, 8)}`,
      tourRequestId: tour.tourRequestId,
      name: tour.name,
      durationDays: tour.durationDays,
      createdBy: actorId,
    })
    .returning('id')
    .executeTakeFirstOrThrow();
  const days = await db.selectFrom('tourDay').selectAll().where('tourId', '=', tourId).execute();
  const mapping = new Map<number, number>();
  for (const day of days) {
    const added = await db
      .insertInto('tourDay')
      .values({
        tourId: copy.id,
        dayNumber: day.dayNumber,
        title: day.title,
        description: day.description,
        administrativeAreaId: day.administrativeAreaId,
        nights: day.nights,
      })
      .returning('id')
      .executeTakeFirstOrThrow();
    const items = await db.selectFrom('tourItem').selectAll().where('tourDayId', '=', day.id).execute();
    for (const item of items) {
      const { id, ...v } = item;
      const next = await db
        .insertInto('tourItem')
        .values({ ...v, tourDayId: added.id })
        .returning('id')
        .executeTakeFirstOrThrow();
      mapping.set(id, next.id);
    }
  }
  return { tourId: copy.id, mapping };
}

export const quotationItineraryRepository = {
  async itemDay(db: Executor, quotationId: number, itemId: number) {
    const row = await db
      .selectFrom('quotationItem as qi')
      .innerJoin('tourItem as ti', 'ti.id', 'qi.tourItemId')
      .innerJoin('tourDay as d', 'd.id', 'ti.tourDayId')
      .select('d.dayNumber')
      .where('qi.id', '=', itemId)
      .where('qi.quotationId', '=', quotationId)
      .executeTakeFirst();
    if (!row) throw new BusinessRuleError('Chọn ngày lịch trình khi đổi NCC hoặc dịch vụ.');
    return row.dayNumber;
  },
  async saveDay(
    db: Executor,
    quotationId: number,
    dayNumber: number,
    title: string,
    description: string | null,
    /** Khu vực / số đêm của ngày; bỏ qua = giữ nguyên (UC-T04). */
    extra: { administrativeAreaId?: number | null; nights?: number } = {},
  ) {
    const tourId = await privateTour(db, quotationId);
    if (extra.administrativeAreaId) {
      const area = await db
        .selectFrom('administrativeArea')
        .select('id')
        .where('id', '=', extra.administrativeAreaId)
        .executeTakeFirst();
      if (!area) throw new BusinessRuleError('Khu vực không tồn tại.');
    }
    const optional = {
      ...(extra.administrativeAreaId !== undefined && { administrativeAreaId: extra.administrativeAreaId }),
      ...(extra.nights !== undefined && { nights: extra.nights }),
    };
    const tour = await db
      .selectFrom('tour')
      .select('durationDays')
      .where('id', '=', tourId)
      .executeTakeFirstOrThrow();
    if (dayNumber > tour.durationDays) {
      if (dayNumber !== tour.durationDays + 1) throw new BusinessRuleError('Chỉ thêm được ngày kế tiếp.');
      await db.updateTable('tour').set({ durationDays: dayNumber }).where('id', '=', tourId).execute();
      const q = await db
        .selectFrom('quotation')
        .select('startDate')
        .where('id', '=', quotationId)
        .executeTakeFirstOrThrow();
      const end = new Date(`${q.startDate}T00:00:00Z`);
      end.setUTCDate(end.getUTCDate() + dayNumber - 1);
      await db
        .updateTable('quotation')
        .set({ endDate: end.toISOString().slice(0, 10) })
        .where('id', '=', quotationId)
        .execute();
    }
    await db
      .insertInto('tourDay')
      .values({ tourId, dayNumber, title, description, ...optional })
      .onConflict((oc) =>
        oc.columns(['tourId', 'dayNumber']).doUpdateSet({ title, description, ...optional }),
      )
      .execute();
  },
  async linkItem(
    db: Executor,
    quotationId: number,
    input: {
      dayNumber: number;
      serviceCategory?: string;
      name: string;
      quantity: number;
      unit?: string;
      sourceItemId?: number;
      servicePriceId?: number | null;
      resource?: ResourceInput;
      /** UC-T03: bữa dịch vụ đảm nhận (B/L/D); không gửi = giữ bữa của dòng cũ cùng loại. */
      meals?: readonly string[];
    },
  ) {
    const tourId = await privateTour(db, quotationId);
    let day = await db
      .selectFrom('tourDay')
      .select('id')
      .where('tourId', '=', tourId)
      .where('dayNumber', '=', input.dayNumber)
      .executeTakeFirst();
    if (!day) {
      const tour = await db
        .selectFrom('tour')
        .select('durationDays')
        .where('id', '=', tourId)
        .executeTakeFirstOrThrow();
      if (input.dayNumber > tour.durationDays)
        throw new BusinessRuleError('Ngày nằm ngoài lịch trình. Hãy thêm ngày trước.');
      day = await db
        .insertInto('tourDay')
        .values({ tourId, dayNumber: input.dayNumber })
        .returning('id')
        .executeTakeFirstOrThrow();
    }
    const current = input.sourceItemId
      ? await db
          .selectFrom('quotationItem as qi')
          .leftJoin('tourItem as ti', 'ti.id', 'qi.tourItemId')
          .selectAll('ti')
          .where('qi.id', '=', input.sourceItemId)
          .where('qi.quotationId', '=', quotationId)
          .executeTakeFirst()
      : undefined;
    const source = await quotationSource(db, quotationId, input, current?.id ? current : undefined);
    const resource = source.resource ?? current;
    const category = source.category;
    if (!category) throw new BusinessRuleError('Cần chọn loại dịch vụ.');
    const max = await db
      .selectFrom('tourItem')
      .select((eb) => eb.fn.max('itemOrder').as('n'))
      .where('tourDayId', '=', day.id)
      .executeTakeFirst();
    const row = await db
      .insertInto('tourItem')
      .values({
        tourDayId: day.id,
        itemOrder: (max?.n ?? 0) + 1,
        description: input.name,
        quantity: input.quantity,
        unit: input.unit ?? current?.unit,
        serviceCategory: category,
        // Sale chọn bữa (UC-T03) → dùng bữa đó; không thì đổi NCC/dịch vụ cùng loại giữ bữa của dòng cũ.
        meals:
          input.meals !== undefined
            ? normalizeMeals(category, input.meals)
            : current && current.serviceCategory === category
              ? normalizeMeals(category, current.meals ?? [])
              : [],
        servicePriceId: input.servicePriceId === undefined ? current?.servicePriceId : input.servicePriceId,
        roomTypeId: resource?.roomTypeId,
        vehicleRouteId: resource?.vehicleRouteId,
        vehicleTypeId: resource?.vehicleTypeId,
        visaServiceId: resource?.visaServiceId,
        menuPackageId: resource?.menuPackageId,
        ticketTypeId: resource?.ticketTypeId,
      })
      .returning('id')
      .executeTakeFirstOrThrow();
    return row.id;
  },
};
