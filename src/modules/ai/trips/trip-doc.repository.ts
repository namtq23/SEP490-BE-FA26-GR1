import { sql } from 'kysely';
import type { Executor } from '../../../db/database.js';

/** Dữ liệu dựng "tài liệu chuyến" (spec BE-AIR §6.2). Không đọc giá để đưa vào văn bản. */
export const tripDocRepository = {
  tour: (db: Executor, id: number) =>
    db
      .selectFrom('tour as t')
      .select(['t.id', 't.code', 't.name', 't.durationDays', 't.status', 't.description'])
      .select((eb) =>
        eb
          .exists(eb.selectFrom('quotation as q').select('q.id').whereRef('q.tourId', '=', 't.id'))
          .as('isProgram'),
      )
      .where('t.id', '=', id)
      .executeTakeFirst(),

  /** KS của các hạng phòng: tên, số sao và hạng sao tương đương (như pricing-context). */
  hotels: async (db: Executor, roomTypeIds: number[]) => {
    if (!roomTypeIds.length) return [];
    return db
      .selectFrom('roomType as rt')
      .innerJoin('hotel as h', 'h.id', 'rt.hotelId')
      .select(['rt.id as roomTypeId', 'h.name', 'h.starRating'])
      .select(
        sql<number[]>`coalesce((select array_agg(st.id) from bbk_travel.star_tier st
          where st.stars = h.star_rating and st.equivalent_tier = coalesce(h.equivalent_tier, 'STANDARD')), '{}')`.as(
          'starTierIds',
        ),
      )
      .where('rt.id', 'in', roomTypeIds)
      .execute();
  },

  /** Báo giá đã chốt (bản chưa xoá) — của các chương trình nhân từ tour mẫu `templateId`, hoặc theo id. */
  confirmed: (db: Executor, filter: { templateId: number } | { quotationId: number }) => {
    let q = db
      .selectFrom('quotation as q')
      .innerJoin('tour as t', 't.id', 'q.tourId')
      .innerJoin('marketSegment as m', 'm.id', 'q.marketSegmentId')
      .select([
        'q.id',
        'q.status',
        'q.tourId',
        't.code as tourCode',
        'q.marketSegmentId',
        'm.name as marketName',
        'q.confirmedAt',
        'q.pricePerPerson',
        'q.currencyCode',
        'q.exchangeRate',
      ])
      .where('q.deletedAt', 'is', null);
    q =
      'templateId' in filter
        ? q.where('t.code', 'like', `QG-${filter.templateId}-%`).where('q.status', '=', 'CONFIRMED')
        : q.where('q.id', '=', filter.quotationId);
    return q.orderBy('q.confirmedAt', 'desc').orderBy('q.id', 'desc').execute();
  },

  /** Tour mẫu đủ điều kiện tìm kiếm: ACTIVE, không phải bản clone của báo giá. */
  templateIds: async (db: Executor) =>
    (
      await db
        .selectFrom('tour as t')
        .select('t.id')
        .where('t.status', '=', 'ACTIVE')
        .where((eb) =>
          eb.not(eb.exists(eb.selectFrom('quotation as q').select('q.id').whereRef('q.tourId', '=', 't.id'))),
        )
        .execute()
    ).map((r) => r.id),

  programIds: async (db: Executor) =>
    (
      await db
        .selectFrom('quotation')
        .select('id')
        .where('status', '=', 'CONFIRMED')
        .where('deletedAt', 'is', null)
        .execute()
    ).map((r) => r.id),
};

export type TripDocRepository = typeof tripDocRepository;
