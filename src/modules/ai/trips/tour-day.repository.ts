import type { Executor } from '../../../db/database.js';

/** BE-AIT-11: map dịch vụ trong ngày mẫu → thực thể (KS, nhà hàng, điểm tham quan) và giờ xe chuẩn. */
export const tourDayRepository = {
  async entities(
    db: Executor,
    ids: {
      roomTypeIds: number[];
      menuPackageIds: number[];
      ticketTypeIds: number[];
      vehicleRouteIds: number[];
    },
  ) {
    const none = [-1];
    const [rooms, menus, tickets, routes] = await Promise.all([
      db
        .selectFrom('roomType')
        .select(['id', 'hotelId'])
        .where('id', 'in', ids.roomTypeIds.length ? ids.roomTypeIds : none)
        .execute(),
      db
        .selectFrom('menuPackage')
        .select(['id', 'restaurantId'])
        .where('id', 'in', ids.menuPackageIds.length ? ids.menuPackageIds : none)
        .execute(),
      db
        .selectFrom('ticketType')
        .select(['id', 'attractionId'])
        .where('id', 'in', ids.ticketTypeIds.length ? ids.ticketTypeIds : none)
        .execute(),
      db
        .selectFrom('vehicleRoute')
        .select(['id', 'standardHours'])
        .where('id', 'in', ids.vehicleRouteIds.length ? ids.vehicleRouteIds : none)
        .execute(),
    ]);
    return {
      hotelOf: new Map(rooms.map((r) => [Number(r.id), Number(r.hotelId)])),
      restaurantOf: new Map(menus.map((r) => [Number(r.id), Number(r.restaurantId)])),
      attractionOf: new Map(tickets.map((r) => [Number(r.id), Number(r.attractionId)])),
      hoursOf: new Map(
        routes.map((r) => [Number(r.id), r.standardHours === null ? null : Number(r.standardHours)]),
      ),
    };
  },
};
