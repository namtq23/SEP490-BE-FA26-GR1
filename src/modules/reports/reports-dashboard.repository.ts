import { sql } from 'kysely';
import type { Executor } from '../../db/database.js';

export interface DashboardQuotationRow {
  id: number;
  quotationNumber: string;
  versionNumber: number;
  status: 'DRAFT' | 'READY' | 'SENT' | 'UNDER_REVIEW' | 'CONFIRMED' | 'CANCELLED';
  marketSegmentId: number;
  createdBy: number;
  ownerName: string;
  partnerName: string;
  currencyCode: string;
  exchangeRateBaseCurrency: string;
  exchangeRate: number;
  totalAmount: number;
  totalCostAmount: number;
  createdAt: string;
  sentAt: string | null;
  confirmedAt: string | null;
}

export interface SupplierRegionRow {
  id: number;
  serviceCategory: string;
  areaId: number | null;
  areaCode: string | null;
  areaName: string | null;
  vehicleRegionId: number | null;
  vehicleRegionCode: string | null;
  vehicleRegionName: string | null;
  countryId?: number | null;
  countryCode?: string | null;
  countryName?: string | null;
  supplierName: string;
}

export const reportsDashboardRepository = {
  /** Báo giá còn hiệu lực (chưa lưu trữ/xoá) chạm tới kỳ từ `from` tới hiện tại. */
  async quotations(db: Executor, from: string): Promise<DashboardQuotationRow[]> {
    const { rows } = await sql<DashboardQuotationRow>`
      select q.id, q.quotation_number, q.version_number, q.status, q.market_segment_id,
        q.created_by, concat_ws(' ', owner.last_name, owner.middle_name, owner.first_name) as owner_name,
        pa.name as partner_name, q.currency_code, q.exchange_rate_base_currency,
        q.exchange_rate, q.total_amount, q.total_cost_amount,
        to_char(q.created_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') as created_at,
        to_char(q.sent_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') as sent_at,
        to_char(q.confirmed_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') as confirmed_at
      from quotation q
      join partner_agent pa on pa.id = q.partner_agent_id
      join app_user owner on owner.id = q.created_by
      where q.deleted_at is null and q.status <> 'ARCHIVED'
        and (q.created_at >= ${from}::date or q.sent_at >= ${from}::date or q.confirmed_at >= ${from}::date)
    `.execute(db);
    return rows;
  },

  /**
   * Doanh thu/giá vốn các dòng còn áp dụng (`v_active_quotation_items`) theo loại dịch vụ,
   * dùng khi báo cáo bị khoá theo bộ phận (`serviceTypes`) — thay cho tính lại cả bộ máy tính giá.
   */
  async itemFiguresByServiceType(db: Executor, quotationIds: number[], serviceTypes: string[]) {
    if (!quotationIds.length || !serviceTypes.length)
      return [] as { quotationId: number; revenue: number; cost: number }[];
    const { rows } = await sql<{ quotationId: number; revenue: number; cost: number }>`
      with classified as (
        select qi.quotation_id, qi.total_amount, qi.cost_total_amount,
          case
            when coalesce(ti.room_type_id, sp.room_type_id) is not null then 'hotel'
            when coalesce(ti.vehicle_route_id, sp.vehicle_route_id) is not null then 'vehicle'
            when coalesce(ti.visa_service_id, sp.visa_service_id) is not null then 'visa'
            when coalesce(ti.menu_package_id, sp.menu_package_id) is not null then 'restaurant'
            when coalesce(ti.ticket_type_id, sp.ticket_type_id) is not null then 'attraction'
          end as service_type
        from v_active_quotation_items qi
        left join tour_item ti on ti.id = qi.tour_item_id
        left join service_price sp on sp.id = qi.service_price_id
        where qi.quotation_id = any(${quotationIds}::bigint[])
      )
      select quotation_id, sum(total_amount) as revenue, sum(cost_total_amount) as cost
      from classified
      where service_type = any(${serviceTypes}::text[])
      group by quotation_id
    `.execute(db);
    return rows;
  },

  segments: (db: Executor) =>
    db
      .selectFrom('marketSegment')
      .select(['id', 'name', 'markupMin', 'markupMax', 'sortOrder'])
      .where('disabled', '=', false)
      .orderBy('sortOrder')
      .execute(),

  seasons: (db: Executor) =>
    db
      .selectFrom('season')
      .select([
        'id',
        'code',
        'name',
        'seasonType',
        'startDate',
        'endDate',
        'priority',
        'defaultSurchargePct',
        'disabled',
      ])
      .execute(),

  async suppliers(db: Executor): Promise<SupplierRegionRow[]> {
    const { rows } = await sql<SupplierRegionRow>`
      select s.id, s.service_category, s.name as supplier_name,
        s.administrative_area_id as area_id, aa.code as area_code, aa.name as area_name,
        s.vehicle_region_id, vr.code as vehicle_region_code, vr.name as vehicle_region_name,
        s.country_id, c.code as country_code, c.name as country_name
      from supplier s
      left join administrative_area aa on aa.id = s.administrative_area_id
      left join vehicle_region vr on vr.id = s.vehicle_region_id
      left join country c on c.id = s.country_id
      where s.status = 'ACTIVE'
    `.execute(db);
    return rows;
  },

  /** Bảng giá còn tính là "có phủ" (Đã duyệt, hoặc hết hạn nhưng từng được duyệt). */
  async approvedSheets(db: Executor) {
    const { rows } = await sql<{ supplierId: number; seasonId: number }>`
      select distinct supplier_id, season_id from price_sheet where status in ('APPROVED', 'EXPIRED')
    `.execute(db);
    return rows;
  },
};
export type ReportsDashboardRepository = typeof reportsDashboardRepository;
