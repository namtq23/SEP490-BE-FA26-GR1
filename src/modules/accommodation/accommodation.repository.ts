import type { Insertable, Updateable } from 'kysely';
import type { DB, Executor } from '../../db/database.js';
import { compact, hasKeys } from '../../shared/object.js';

const HOTEL_COLUMNS = ['id', 'supplierId', 'name', 'address', 'starRating', 'equivalentTier'] as const;

export const accommodationRepository = {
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
