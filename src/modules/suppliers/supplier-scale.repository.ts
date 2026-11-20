import type { Executor } from '../../db/database.js';

/**
 * Dữ liệu cột "Hạng / quy mô" cho các NCC trên trang danh sách (tối đa pageSize id):
 * khách sạn = hạng sao; xe = số chỗ các loại xe có giá; nhà hàng = khoảng giá suất;
 * cảnh điểm = loại vé; visa = loại visa. Giá chỉ tính dòng `service_price` còn hiệu lực.
 * `supplierIds` phải khác rỗng (Kysely không nhận `in ()`).
 */
export async function findScaleFacets(db: Executor, supplierIds: number[]) {
  const [hotels, seats, meals, tickets, visas] = await Promise.all([
    db
      .selectFrom('hotel')
      .leftJoin('starTier', (j) =>
        j
          .onRef('starTier.stars', '=', 'hotel.starRating')
          .onRef('starTier.equivalentTier', '=', 'hotel.equivalentTier'),
      )
      .select(['hotel.supplierId', 'hotel.starRating', 'starTier.name as starTierName'])
      .where('hotel.supplierId', 'in', supplierIds)
      .orderBy('hotel.id')
      .execute(),
    db
      .selectFrom('servicePrice as sp')
      .innerJoin('vehicleRoute as r', 'r.id', 'sp.vehicleRouteId')
      .innerJoin('vehicleType as vt', 'vt.id', 'sp.vehicleTypeId')
      .select(['r.supplierId', 'vt.seatCapacity'])
      .distinct()
      .where('r.supplierId', 'in', supplierIds)
      .where('sp.isActive', '=', true)
      .orderBy('vt.seatCapacity')
      .execute(),
    db
      .selectFrom('servicePrice as sp')
      .innerJoin('menuPackage as m', 'm.id', 'sp.menuPackageId')
      .innerJoin('restaurant as rs', 'rs.id', 'm.restaurantId')
      .select((eb) => [
        'rs.supplierId',
        'sp.currencyCode',
        eb.fn.min<number>('sp.netPrice').as('minPrice'),
        eb.fn.max<number>('sp.netPrice').as('maxPrice'),
        eb.fn.countAll<number>().as('priceCount'),
      ])
      .where('rs.supplierId', 'in', supplierIds)
      .where('sp.isActive', '=', true)
      .groupBy(['rs.supplierId', 'sp.currencyCode'])
      .orderBy('priceCount', 'desc')
      .execute(),
    db
      .selectFrom('ticketType as t')
      .innerJoin('attraction as a', 'a.id', 't.attractionId')
      .select(['a.supplierId', 't.name'])
      .distinct()
      .where('a.supplierId', 'in', supplierIds)
      .where('a.status', '=', 'ACTIVE')
      .orderBy('t.name')
      .execute(),
    db
      .selectFrom('visaService as v')
      .innerJoin('visaType as vt', 'vt.id', 'v.visaTypeId')
      .select(['v.supplierId', 'vt.name'])
      .distinct()
      .where('v.supplierId', 'in', supplierIds)
      .orderBy('vt.name')
      .execute(),
  ]);
  return { hotels, seats, meals, tickets, visas };
}

export type ScaleFacets = Awaited<ReturnType<typeof findScaleFacets>>;
