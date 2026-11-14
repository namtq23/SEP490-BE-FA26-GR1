import { randomUUID } from 'node:crypto';
import { sql } from 'kysely';
import type { Executor } from '../../db/database.js';
import { offsetOf } from '../../shared/http/pagination.js';
import type { CreateTour, TourQuery, UpdateTour } from './tours.schemas.js';

/** Tên mặc định của bản sao, cắt cho vừa giới hạn 255 ký tự của cột tour.name. */
export const copyName = (name: string) => {
  const suffix = ' (bản sao)';
  return name.slice(0, 255 - suffix.length) + suffix;
};

/** Tour mẫu dùng chung cho mọi seller; loại các chương trình đã gắn báo giá (bản clone riêng của đoàn). */
const templates = (db: Executor) =>
  db
    .selectFrom('tour as t')
    .where((eb) =>
      eb.not(eb.exists(eb.selectFrom('quotation as q').select('q.id').whereRef('q.tourId', '=', 't.id'))),
    );

const creatorName = () =>
  sql<string>`(SELECT concat_ws(' ', u.last_name, u.middle_name, u.first_name)
    FROM bbk_travel.app_user u WHERE u.id = t.created_by)`.as('createdByName');

export const toursRepository = {
  async list(db: Executor, query: TourQuery) {
    let base = templates(db);
    if (query.search)
      base = base.where((eb) =>
        eb.or([eb('t.name', 'ilike', `%${query.search}%`), eb('t.code', 'ilike', `%${query.search}%`)]),
      );
    if (query.durationDays) base = base.where('t.durationDays', '=', query.durationDays);
    const [rows, count] = await Promise.all([
      base
        .selectAll('t')
        .select(creatorName)
        .select((eb) =>
          eb
            .selectFrom('tourDay as d')
            .select((sub) => sub.fn.countAll<number>().as('n'))
            .whereRef('d.tourId', '=', 't.id')
            .where((sub) =>
              sub.or([
                sub('d.description', 'is not', null),
                sub.exists(
                  sub.selectFrom('tourItem as i').select('i.id').whereRef('i.tourDayId', '=', 'd.id'),
                ),
              ]),
            )
            .as('plannedDayCount'),
        )
        .orderBy('t.id', 'desc')
        .limit(query.pageSize)
        .offset(offsetOf(query))
        .execute(),
      base.select((eb) => eb.fn.countAll<number>().as('total')).executeTakeFirstOrThrow(),
    ]);
    return {
      rows: rows.map((r) => ({ ...r, plannedDayCount: Number(r.plannedDayCount) })),
      total: Number(count.total),
    };
  },
  find: (db: Executor, id: number) =>
    templates(db).selectAll('t').select(creatorName).where('t.id', '=', id).executeTakeFirst(),
  lock: (db: Executor, id: number) =>
    db.selectFrom('tour').select('id').where('id', '=', id).forUpdate().executeTakeFirst(),
  async days(db: Executor, tourId: number) {
    const days = await db
      .selectFrom('tourDay')
      .selectAll()
      .where('tourId', '=', tourId)
      .orderBy('dayNumber')
      .execute();
    if (!days.length) return [];
    const items = await db
      .selectFrom('tourItem')
      .selectAll()
      .where(
        'tourDayId',
        'in',
        days.map((d) => d.id),
      )
      .orderBy('itemOrder')
      .execute();
    return days.map((d) => ({ ...d, items: items.filter((i) => i.tourDayId === d.id) }));
  },
  async create(db: Executor, actorId: number, input: CreateTour) {
    const row = await db
      .insertInto('tour')
      .values({
        code: `T-${randomUUID().slice(0, 18)}`,
        name: input.name,
        durationDays: input.durationDays,
        createdBy: actorId,
      })
      .returning('id')
      .executeTakeFirstOrThrow();
    await db
      .insertInto('tourDay')
      .values(
        input.dayTitles.map((title, index) => ({
          tourId: row.id,
          dayNumber: index + 1,
          title: title || null,
        })),
      )
      .execute();
    return row.id;
  },
  /** Sao chép tour mẫu + ngày + dịch vụ (kể cả liên kết NCC); người bấm thành người tạo bản sao. */
  async duplicate(db: Executor, actorId: number, sourceId: number, name: string) {
    const source = await db
      .selectFrom('tour')
      .select(['durationDays'])
      .where('id', '=', sourceId)
      .executeTakeFirstOrThrow();
    const row = await db
      .insertInto('tour')
      .values({
        code: `T-${randomUUID().slice(0, 18)}`,
        name,
        durationDays: source.durationDays,
        createdBy: actorId,
      })
      .returning('id')
      .executeTakeFirstOrThrow();
    const days = await db
      .selectFrom('tourDay')
      .selectAll()
      .where('tourId', '=', sourceId)
      .orderBy('dayNumber')
      .execute();
    for (const day of days) {
      const copy = await db
        .insertInto('tourDay')
        .values({ tourId: row.id, dayNumber: day.dayNumber, title: day.title, description: day.description })
        .returning('id')
        .executeTakeFirstOrThrow();
      await db
        .insertInto('tourItem')
        .columns([
          'tourDayId',
          'itemOrder',
          'description',
          'serviceCategory',
          'quantity',
          'unit',
          'roomTypeId',
          'vehicleRouteId',
          'vehicleTypeId',
          'visaServiceId',
          'menuPackageId',
          'ticketTypeId',
          'servicePriceId',
        ])
        .expression((eb) =>
          eb
            .selectFrom('tourItem as i')
            .select((s) => [
              s.val(copy.id).as('tourDayId'),
              'i.itemOrder',
              'i.description',
              'i.serviceCategory',
              'i.quantity',
              'i.unit',
              'i.roomTypeId',
              'i.vehicleRouteId',
              'i.vehicleTypeId',
              'i.visaServiceId',
              'i.menuPackageId',
              'i.ticketTypeId',
              'i.servicePriceId',
            ])
            .where('i.tourDayId', '=', day.id),
        )
        .execute();
    }
    return row.id;
  },
  /** Số báo giá đã tạo từ tour mẫu này (chương trình clone mang mã QG-<templateId>-…). */
  async derivedQuotationCount(db: Executor, templateId: number) {
    const row = await db
      .selectFrom('tour')
      .select((eb) => eb.fn.countAll<number>().as('n'))
      .where('code', 'like', `QG-${templateId}-%`)
      .executeTakeFirstOrThrow();
    return Number(row.n);
  },
  /** Xoá cứng tour mẫu: dịch vụ → ngày → tour (FK không cascade). Báo giá chỉ trỏ vào bản clone nên không bị ảnh hưởng. */
  async remove(db: Executor, id: number) {
    await db
      .deleteFrom('tourItem')
      .where('tourDayId', 'in', (eb) => eb.selectFrom('tourDay').select('id').where('tourId', '=', id))
      .execute();
    await db.deleteFrom('tourDay').where('tourId', '=', id).execute();
    await db.deleteFrom('tour').where('id', '=', id).execute();
  },
  update: (db: Executor, id: number, input: UpdateTour) =>
    db.updateTable('tour').set(input).where('id', '=', id).execute(),
  async resize(db: Executor, tourId: number, previous: number, next: number) {
    if (next < previous)
      await db.deleteFrom('tourDay').where('tourId', '=', tourId).where('dayNumber', '>', next).execute();
    if (next > previous)
      await db
        .insertInto('tourDay')
        .values(
          Array.from({ length: next - previous }, (_, i) => ({
            tourId,
            dayNumber: previous + i + 1,
          })),
        )
        .execute();
  },
};
export type ToursRepository = typeof toursRepository;
