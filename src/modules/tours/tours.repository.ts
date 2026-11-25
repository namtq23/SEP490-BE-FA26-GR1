import { randomUUID } from 'node:crypto';
import { sql } from 'kysely';
import { tourCode } from './tour-code.js';
import type { Executor } from '../../db/database.js';
import { offsetOf } from '../../shared/http/pagination.js';
import type { CreateTour, TourListQuery, UpdateTour } from './tours.schemas.js';

/**
 * Tour mẫu người xem thấy được: tour Hoàn tất của mọi seller + tour Nháp của chính mình; loại các
 * chương trình đã gắn báo giá (bản clone riêng của đoàn).
 */
const templates = (db: Executor, viewerId: number) =>
  db
    .selectFrom('tour as t')
    .where((eb) =>
      eb.not(eb.exists(eb.selectFrom('quotation as q').select('q.id').whereRef('q.tourId', '=', 't.id'))),
    )
    .where((eb) => eb.or([eb('t.status', '<>', 'DRAFT'), eb('t.createdBy', '=', viewerId)]));

/** Mã tạm khi chèn (cần id mới sinh được mã TM-xxxx). */
const pendingCode = () => `TMP-${randomUUID().slice(0, 18)}`;

const creatorName = () =>
  sql<string>`(SELECT concat_ws(' ', u.last_name, u.middle_name, u.first_name)
    FROM bbk_travel.app_user u WHERE u.id = t.created_by)`.as('createdByName');

export const toursRepository = {
  /** Kiểm tra yêu cầu tour đối tác tồn tại trước khi gắn vào tour mới (UC-T02). */
  tourRequest: (db: Executor, id: number) =>
    db.selectFrom('tourRequest').select('id').where('id', '=', id).executeTakeFirst(),
  async list(db: Executor, viewerId: number, query: TourListQuery) {
    let base = templates(db, viewerId);
    if (query.search)
      base = base.where((eb) =>
        eb.or([eb('t.name', 'ilike', `%${query.search}%`), eb('t.code', 'ilike', `%${query.search}%`)]),
      );
    if (query.durationDays) base = base.where('t.durationDays', '=', query.durationDays);
    if (query.minDays) base = base.where('t.durationDays', '>=', query.minDays);
    if (query.maxDays) base = base.where('t.durationDays', '<=', query.maxDays);
    if (query.createdById) base = base.where('t.createdBy', '=', query.createdById);
    if (query.status) base = base.where('t.status', '=', query.status);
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
  /** Người đã tạo tour mẫu (cho bộ lọc "Người tạo"), kèm số tour. */
  async creators(db: Executor, viewerId: number) {
    const rows = await templates(db, viewerId)
      .innerJoin('appUser as u', 'u.id', 't.createdBy')
      .select((eb) => [
        'u.id as id',
        sql<string>`concat_ws(' ', u.last_name, u.middle_name, u.first_name)`.as('name'),
        eb.fn.countAll<number>().as('tourCount'),
      ])
      .groupBy(['u.id', 'u.lastName', 'u.middleName', 'u.firstName'])
      .orderBy('name')
      .execute();
    return rows.map((r) => ({ ...r, tourCount: Number(r.tourCount) }));
  },
  find: (db: Executor, id: number, viewerId: number) =>
    templates(db, viewerId).selectAll('t').select(creatorName).where('t.id', '=', id).executeTakeFirst(),
  /** Mã các bản sao đã có của một tour gốc (kể cả bản Nháp của người khác) để đánh số BS tiếp theo. */
  copyCodes: async (db: Executor, root: string) =>
    (await db.selectFrom('tour').select('code').where('code', 'like', `${root}-BS%`).execute()).map(
      (r) => r.code,
    ),
  setStatus: (db: Executor, id: number, status: 'DRAFT' | 'ACTIVE') =>
    db.updateTable('tour').set({ status }).where('id', '=', id).execute(),
  lock: (db: Executor, id: number) =>
    db.selectFrom('tour').select('id').where('id', '=', id).forUpdate().executeTakeFirst(),
  async days(db: Executor, tourId: number) {
    const days = await db
      .selectFrom('tourDay as d')
      .leftJoin('administrativeArea as a', 'a.id', 'd.administrativeAreaId')
      .selectAll('d')
      .select('a.name as areaName')
      .where('d.tourId', '=', tourId)
      .orderBy('d.dayNumber')
      .execute();
    if (!days.length) return [];
    // Kèm tên NCC đã gắn (qua hạng phòng/tuyến xe/visa/menu/vé) để màn soạn ngày hiện rõ dịch vụ thuộc NCC nào.
    const items = await db
      .selectFrom('tourItem as i')
      .leftJoin('roomType as rt', 'rt.id', 'i.roomTypeId')
      .leftJoin('hotel as h', 'h.id', 'rt.hotelId')
      .leftJoin('vehicleRoute as vr', 'vr.id', 'i.vehicleRouteId')
      .leftJoin('visaService as vs', 'vs.id', 'i.visaServiceId')
      .leftJoin('menuPackage as mp', 'mp.id', 'i.menuPackageId')
      .leftJoin('restaurant as r', 'r.id', 'mp.restaurantId')
      .leftJoin('ticketType as tt', 'tt.id', 'i.ticketTypeId')
      .leftJoin('attraction as a', 'a.id', 'tt.attractionId')
      .leftJoin('supplier as s', (join) =>
        join.on((eb) =>
          eb(
            's.id',
            '=',
            eb.fn.coalesce('h.supplierId', 'vr.supplierId', 'vs.supplierId', 'r.supplierId', 'a.supplierId'),
          ),
        ),
      )
      .selectAll('i')
      .select(['s.id as supplierId', 's.name as supplierName'])
      .where(
        'i.tourDayId',
        'in',
        days.map((d) => d.id),
      )
      .orderBy('i.itemOrder')
      .execute();
    const dayIds = days.map((d) => d.id);
    const { rows: areaRows } = await sql<{ tourDayId: number; areaId: number; areaName: string }>`
      SELECT tda.tour_day_id AS "tourDayId", a.id AS "areaId", a.name AS "areaName"
      FROM tour_day_area tda
      JOIN administrative_area a ON a.id = tda.administrative_area_id
      WHERE tda.tour_day_id = ANY(${dayIds})
      ORDER BY a.name, a.id
    `.execute(db);
    return days.map((d) => {
      const dayAreas = areaRows.filter((r) => r.tourDayId === d.id);
      const administrativeAreaIds = dayAreas.length
        ? dayAreas.map((r) => Number(r.areaId))
        : d.administrativeAreaId
          ? [d.administrativeAreaId]
          : [];
      const areaNames = dayAreas.length ? dayAreas.map((r) => r.areaName) : d.areaName ? [d.areaName] : [];
      return {
        ...d,
        administrativeAreaIds,
        areaNames,
        items: items.filter((i) => i.tourDayId === d.id),
      };
    });
  },
  async create(db: Executor, actorId: number, input: CreateTour) {
    const row = await db
      .insertInto('tour')
      .values({
        code: pendingCode(),
        name: input.name,
        description: input.description ?? null,
        durationDays: input.durationDays,
        createdBy: actorId,
        tourRequestId: input.tourRequestId ?? null,
      })
      .returning('id')
      .executeTakeFirstOrThrow();
    await db
      .updateTable('tour')
      .set({ code: tourCode(row.id) })
      .where('id', '=', row.id)
      .execute();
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
  /**
   * Sao chép tour mẫu + ngày + dịch vụ (kể cả liên kết NCC); người bấm thành người tạo bản sao.
   * Bản sao ở trạng thái Nháp để người tạo sửa tên / mô tả / dịch vụ trước khi Hoàn tất.
   */
  async duplicate(db: Executor, actorId: number, sourceId: number, copy: { name: string; code: string }) {
    const source = await db
      .selectFrom('tour')
      .select(['durationDays', 'description'])
      .where('id', '=', sourceId)
      .executeTakeFirstOrThrow();
    const row = await db
      .insertInto('tour')
      .values({
        code: copy.code,
        name: copy.name,
        description: source.description,
        durationDays: source.durationDays,
        createdBy: actorId,
        status: 'DRAFT',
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
        .values({
          tourId: row.id,
          dayNumber: day.dayNumber,
          title: day.title,
          description: day.description,
          administrativeAreaId: day.administrativeAreaId,
          nights: day.nights,
        })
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
          'meals',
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
              'i.meals',
              'i.roomTypeId',
              'i.vehicleRouteId',
              'i.vehicleTypeId',
              'i.visaServiceId',
              'i.menuPackageId',
              'i.ticketTypeId',
              'i.servicePriceId',
            ])
            .where('i.tourDayId', '=', day.id)
            // UC-D09: tour mới không mang dòng visa.
            .where((w) => w.or([w('i.serviceCategory', 'is', null), w('i.serviceCategory', '<>', 'VISA')])),
        )
        .execute();
    }
    return row.id;
  },
  /** Số báo giá còn hiệu lực đã tạo từ tour mẫu này (chương trình clone mang mã QG-<templateId>-…; bỏ báo giá nháp đã xoá). */
  async derivedQuotationCount(db: Executor, templateId: number) {
    const row = await db
      .selectFrom('tour as t')
      .innerJoin('quotation as q', 'q.tourId', 't.id')
      .select((eb) => eb.fn.countAll<number>().as('n'))
      .where('t.code', 'like', `QG-${templateId}-%`)
      .where('q.deletedAt', 'is', null)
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
