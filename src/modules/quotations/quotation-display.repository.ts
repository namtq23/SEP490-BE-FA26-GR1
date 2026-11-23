import { sql } from 'kysely';
import type { Executor } from '../../db/database.js';

/**
 * Tên dịch vụ theo ngôn ngữ in, ghép từ tài nguyên liên kết (khách sạn · hạng phòng, nhà hàng · gói ăn,
 * điểm tham quan · loại vé, tuyến xe, dịch vụ visa). NULL khi thiếu bất kỳ phần nào → FE in tiếng Việt
 * và báo "chưa có bản dịch", thay vì in nửa Việt nửa Anh.
 */
function localizedName(lang: 'en' | 'zh') {
  const col = (alias: string) => sql.raw(`${alias}.name_${lang}`);
  const pair = (a: string, b: string) =>
    sql`case when ${col(a)} is not null and ${col(b)} is not null then ${col(a)} || ' · ' || ${col(b)} end`;
  return sql<
    string | null
  >`coalesce(${pair('h', 'rt')}, ${col('vr')}, ${col('vs')}, ${pair('r', 'mp')}, ${pair('a', 'tt')})`;
}

/** Display metadata comes from linked itinerary/resources, never from parsing service names. */
export const quotationDisplayRepository = {
  itinerary: (db: Executor, quotationId: number) =>
    db
      .selectFrom('tourDay as d')
      .innerJoin('quotation as q', 'q.tourId', 'd.tourId')
      .leftJoin('administrativeArea as ar', 'ar.id', 'd.administrativeAreaId')
      .select([
        'd.dayNumber',
        'd.title',
        'd.description',
        'd.administrativeAreaId',
        'd.nights',
        'ar.name as areaName',
      ])
      .where('q.id', '=', quotationId)
      .orderBy('d.dayNumber')
      .execute(),

  items: (db: Executor, quotationId: number) =>
    db
      .selectFrom('quotationItem as qi')
      .innerJoin('quotation as q', 'q.id', 'qi.quotationId')
      .leftJoin('tourItem as ti', 'ti.id', 'qi.tourItemId')
      .leftJoin('tourDay as td', 'td.id', 'ti.tourDayId')
      .leftJoin('servicePrice as sp', 'sp.id', 'qi.servicePriceId')
      .leftJoin('roomType as rt', (j) =>
        j.onRef('rt.id', '=', sql<number>`coalesce(ti.room_type_id, sp.room_type_id)`),
      )
      .leftJoin('hotel as h', 'h.id', 'rt.hotelId')
      .leftJoin('vehicleRoute as vr', (j) =>
        j.onRef('vr.id', '=', sql<number>`coalesce(ti.vehicle_route_id, sp.vehicle_route_id)`),
      )
      .leftJoin('visaService as vs', (j) =>
        j.onRef('vs.id', '=', sql<number>`coalesce(ti.visa_service_id, sp.visa_service_id)`),
      )
      .leftJoin('menuPackage as mp', (j) =>
        j.onRef('mp.id', '=', sql<number>`coalesce(ti.menu_package_id, sp.menu_package_id)`),
      )
      .leftJoin('restaurant as r', 'r.id', 'mp.restaurantId')
      .leftJoin('ticketType as tt', (j) =>
        j.onRef('tt.id', '=', sql<number>`coalesce(ti.ticket_type_id, sp.ticket_type_id)`),
      )
      .leftJoin('attraction as a', 'a.id', 'tt.attractionId')
      .leftJoin('priceContract as pc', 'pc.id', 'sp.priceContractId')
      .leftJoin('supplier as s', (j) =>
        j.onRef(
          's.id',
          '=',
          sql<number>`coalesce(h.supplier_id, vr.supplier_id, vs.supplier_id, r.supplier_id, a.supplier_id, pc.supplier_id)`,
        ),
      )
      .select([
        'qi.id',
        'td.dayNumber',
        's.id as supplierId',
        's.name as supplierName',
        's.nameEn as supplierNameEn',
        's.chineseName as supplierNameZh',
        'sp.validFrom',
        'sp.validTo',
        'pc.contractNumber',
        'pc.validTo as contractValidTo',
      ])
      .select(sql<string | null>`coalesce(ti.service_category, s.service_category)`.as('serviceCategory'))
      .select(sql<string[]>`coalesce(ti.meals, '{}')`.as('meals'))
      .select(localizedName('en').as('nameEn'))
      .select(localizedName('zh').as('nameZh'))
      .select(
        sql<boolean>`sp.id is null or (
        sp.is_active and sp.pricing_unit = qi.unit
        and (sp.market_segment_id is null or sp.market_segment_id = q.market_segment_id)
        and (ti.id is null or (
          sp.room_type_id is not distinct from ti.room_type_id
          and sp.vehicle_route_id is not distinct from ti.vehicle_route_id
          and sp.vehicle_type_id is not distinct from ti.vehicle_type_id
          and sp.visa_service_id is not distinct from ti.visa_service_id
          and sp.menu_package_id is not distinct from ti.menu_package_id
          and sp.ticket_type_id is not distinct from ti.ticket_type_id
        )))`.as('priceMatchesContext'),
      )
      .where('qi.quotationId', '=', quotationId)
      .execute(),
};
