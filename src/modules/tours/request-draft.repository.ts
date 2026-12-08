import type { Executor } from '../../db/database.js';

export const requestDraftRepository = {
  existing: (db: Executor, requestId: number, actorId: number) =>
    db
      .selectFrom('tour as t')
      .select('t.id')
      .where('t.tourRequestId', '=', requestId)
      .where('t.createdBy', '=', actorId)
      .where('t.status', '=', 'DRAFT')
      .where((eb) =>
        eb.exists(
          eb
            .selectFrom('tourDay as d')
            .select('d.id')
            .whereRef('d.tourId', '=', 't.id')
            .where((day) =>
              day.or([
                day('d.description', 'is not', null),
                day('d.title', 'is not', null),
                day.exists(
                  day.selectFrom('tourItem as i').select('i.id').whereRef('i.tourDayId', '=', 'd.id'),
                ),
              ]),
            ),
        ),
      )
      .where((eb) =>
        eb.not(eb.exists(eb.selectFrom('quotation as q').select('q.id').whereRef('q.tourId', '=', 't.id'))),
      )
      .orderBy('t.id', 'desc')
      .executeTakeFirst(),

  areas: (db: Executor) => db.selectFrom('administrativeArea').select(['id', 'name', 'parentId']).execute(),

  tier: (db: Executor, id: number) =>
    db.selectFrom('starTier').select(['stars', 'equivalentTier']).where('id', '=', id).executeTakeFirst(),

  rooms: (db: Executor, areaIds: number[]) =>
    db
      .selectFrom('roomType as rt')
      .innerJoin('hotel as h', 'h.id', 'rt.hotelId')
      .innerJoin('supplier as s', 's.id', 'h.supplierId')
      .select([
        'rt.id',
        'rt.name as option',
        'h.id as venueId',
        'h.name',
        'h.nameEn',
        'h.nameZh',
        'h.starRating',
        'h.equivalentTier',
        's.administrativeAreaId',
      ])
      .where('rt.isActive', '=', true)
      .where('s.status', '=', 'ACTIVE')
      .where('s.administrativeAreaId', 'in', areaIds)
      .execute(),

  menus: (db: Executor, areaIds: number[]) =>
    db
      .selectFrom('menuPackage as mp')
      .innerJoin('restaurant as r', 'r.id', 'mp.restaurantId')
      .innerJoin('supplier as s', 's.id', 'r.supplierId')
      .select([
        'mp.id',
        'mp.name as option',
        'mp.mealType',
        'mp.minimumGuests',
        'mp.menuItems',
        'r.id as venueId',
        'r.name',
        's.administrativeAreaId',
      ])
      .where('mp.isActive', '=', true)
      .where('r.status', '=', 'ACTIVE')
      .where('s.status', '=', 'ACTIVE')
      .where('s.administrativeAreaId', 'in', areaIds)
      .execute(),

  tickets: (db: Executor, areaIds: number[]) =>
    db
      .selectFrom('ticketType as tt')
      .innerJoin('attraction as a', 'a.id', 'tt.attractionId')
      .innerJoin('supplier as s', 's.id', 'a.supplierId')
      .select([
        'tt.id',
        'tt.name as option',
        'a.id as venueId',
        'a.name',
        'a.nameEn',
        'a.nameZh',
        's.administrativeAreaId',
      ])
      .where('tt.isActive', '=', true)
      .where('a.status', '=', 'ACTIVE')
      .where('s.status', '=', 'ACTIVE')
      .where('s.administrativeAreaId', 'in', areaIds)
      .execute(),
};
