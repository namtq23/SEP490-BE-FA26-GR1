import { sql, type Insertable, type Updateable } from 'kysely';
import type { DB, Executor } from '../../db/database.js';
import { offsetOf } from '../../shared/http/pagination.js';
import { compact, hasKeys } from '../../shared/object.js';
import type { HotelListQuery } from './accommodation.schemas.js';

const HOTEL_COLUMNS = ['id', 'supplierId', 'name', 'address', 'starRating', 'equivalentTier'] as const;

const countOf = async (query: Promise<{ n: string | number | bigint } | undefined>) =>
  Number((await query)?.n ?? 0);

export const accommodationRepository = {
  /** Tra cứu khách sạn (BE-ACC-08): kèm NCC và số hạng phòng (subquery, không N+1). */
  async searchHotels(db: Executor, q: HotelListQuery) {
    let base = db.selectFrom('hotel as h').innerJoin('supplier as s', 's.id', 'h.supplierId');
    if (q.supplierId) base = base.where('h.supplierId', '=', q.supplierId);
    if (q.starRating) base = base.where('h.starRating', '=', q.starRating);
    if (q.equivalentTier) base = base.where('h.equivalentTier', '=', q.equivalentTier);
    if (q.supplierStatus) base = base.where('s.status', '=', q.supplierStatus);
    if (q.search) {
      const term = `%${q.search}%`;
      base = base.where((eb) => eb.or([eb('h.name', 'ilike', term), eb('h.address', 'ilike', term)]));
    }
    const [rows, count] = await Promise.all([
      base
        .select([
          'h.id',
          'h.supplierId',
          'h.name',
          'h.address',
          'h.starRating',
          'h.equivalentTier',
          's.code as supplierCode',
          's.name as supplierName',
          's.status as supplierStatus',
        ])
        .select((eb) =>
          eb
            .selectFrom('roomType as r')
            .whereRef('r.hotelId', '=', 'h.id')
            .select(eb.fn.countAll<number>().as('n'))
            .as('roomTypeCount'),
        )
        .orderBy('h.name')
        .orderBy('h.id')
        .limit(q.pageSize)
        .offset(offsetOf(q))
        .execute(),
      base.select((eb) => eb.fn.countAll<number>().as('total')).executeTakeFirstOrThrow(),
    ]);
    return {
      rows: rows.map((r) => ({ ...r, roomTypeCount: Number(r.roomTypeCount ?? 0) })),
      total: Number(count.total),
    };
  },

  /** Chi tiết hạng phòng (BE-ACC-09) kèm khách sạn và NCC. */
  findRoomTypeDetail: (db: Executor, id: number) =>
    db
      .selectFrom('roomType as r')
      .innerJoin('hotel as h', 'h.id', 'r.hotelId')
      .innerJoin('supplier as s', 's.id', 'h.supplierId')
      .select([
        'r.id',
        'r.hotelId',
        'r.name',
        'r.nameEn',
        'r.nameZh',
        'r.maxOccupancy',
        'r.bedType',
        'r.isRoh',
        'h.name as hotelName',
        'h.starRating as hotelStarRating',
        's.id as supplierId',
        's.code as supplierCode',
        's.name as supplierName',
        's.status as supplierStatus',
      ])
      .where('r.id', '=', id)
      .executeTakeFirst(),

  countRoomTypes: (db: Executor, hotelId: number) =>
    countOf(
      db
        .selectFrom('roomType')
        .select((eb) => eb.fn.countAll<number>().as('n'))
        .where('hotelId', '=', hotelId)
        .executeTakeFirst(),
    ),

  /**
   * Nơi đang dùng hạng phòng (FK RESTRICT). `tour_group_service` chỉ có ở DB 57 bảng (06) nên đếm
   * khi bảng tồn tại — chạy được cả trên DB của 00_init.sql.
   */
  async countRoomTypeUsage(db: Executor, id: number) {
    const [servicePriceCount, tourItemCount, groupService] = await Promise.all([
      countOf(
        db
          .selectFrom('servicePrice')
          .select((eb) => eb.fn.countAll<number>().as('n'))
          .where('roomTypeId', '=', id)
          .executeTakeFirst(),
      ),
      countOf(
        db
          .selectFrom('tourItem')
          .select((eb) => eb.fn.countAll<number>().as('n'))
          .where('roomTypeId', '=', id)
          .executeTakeFirst(),
      ),
      sql<{ n: string | null }>`
        SELECT CASE WHEN to_regclass('bbk_travel.tour_group_service') IS NULL THEN 0
          ELSE (SELECT count(*) FROM bbk_travel.tour_group_service WHERE room_type_id = ${id}) END AS n`.execute(
        db,
      ),
    ]);
    return { servicePriceCount, tourItemCount, tourGroupServiceCount: Number(groupService.rows[0]?.n ?? 0) };
  },

  async deleteHotel(db: Executor, id: number): Promise<boolean> {
    const res = await db.deleteFrom('hotel').where('id', '=', id).executeTakeFirst();
    return res.numDeletedRows > 0n;
  },

  async deleteRoomType(db: Executor, id: number): Promise<boolean> {
    const res = await db.deleteFrom('roomType').where('id', '=', id).executeTakeFirst();
    return res.numDeletedRows > 0n;
  },

  listHotels: (db: Executor, supplierId: number) =>
    db
      .selectFrom('hotel')
      .select(HOTEL_COLUMNS)
      .where('supplierId', '=', supplierId)
      .orderBy('name')
      .execute(),

  findHotel: (db: Executor, id: number) =>
    db.selectFrom('hotel').select(HOTEL_COLUMNS).where('id', '=', id).executeTakeFirst(),

  insertHotel: (db: Executor, v: Omit<Insertable<DB['hotel']>, 'supplierCategory'>) =>
    db.insertInto('hotel').values(v).returning(HOTEL_COLUMNS).executeTakeFirstOrThrow(),

  updateHotel(db: Executor, id: number, v: Omit<Updateable<DB['hotel']>, 'supplierId' | 'supplierCategory'>) {
    const values = compact(v);
    if (!hasKeys(values)) return accommodationRepository.findHotel(db, id);
    return db
      .updateTable('hotel')
      .set(values)
      .where('id', '=', id)
      .returning(HOTEL_COLUMNS)
      .executeTakeFirst();
  },

  listRoomTypes: (db: Executor, hotelId: number) =>
    db.selectFrom('roomType').selectAll().where('hotelId', '=', hotelId).orderBy('name').execute(),

  insertRoomType: (db: Executor, v: Insertable<DB['roomType']>) =>
    db.insertInto('roomType').values(v).returningAll().executeTakeFirstOrThrow(),

  updateRoomType(db: Executor, id: number, v: Omit<Updateable<DB['roomType']>, 'hotelId'>) {
    const values = compact(v);
    if (!hasKeys(values))
      return db.selectFrom('roomType').selectAll().where('id', '=', id).executeTakeFirst();
    return db.updateTable('roomType').set(values).where('id', '=', id).returningAll().executeTakeFirst();
  },
};

export type AccommodationRepository = typeof accommodationRepository;
