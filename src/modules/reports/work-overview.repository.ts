import { sql } from 'kysely';
import type { Executor } from '../../db/database.js';

export interface WorkLine {
  id: number;
  quotationId: number;
  name: string;
  supplierName: string | null;
  dayNumber: number | null;
  priceSource: string;
  sourceUnitPrice: number | null;
  sourceCurrencyCode: string | null;
  conversionRate: number | null;
  isApplied: boolean;
  included: boolean;
  validFrom: string | null;
  validTo: string | null;
  priceMatchesContext: boolean;
}
export interface CurrencyFinance {
  currencyCode: string;
  revenue: number;
  cost: number;
  grossProfit: number;
  marginPct: number | null;
  quotationCount: number;
}

export const workOverviewRepository = {
  async lines(db: Executor, quotationIds: number[]) {
    if (!quotationIds.length) return [];
    const { rows } = await sql<WorkLine>`
      select qi.id, qi.quotation_id, qi.name, td.day_number, qi.price_source,
        qi.source_unit_price, qi.source_currency_code, qi.conversion_rate, qi.is_applied,
        exists(select 1 from v_active_quotation_items v where v.id = qi.id) as included,
        s.name as supplier_name, sp.valid_from, sp.valid_to,
        sp.id is null or (sp.is_active and sp.pricing_unit = qi.unit
          and (sp.market_segment_id is null or sp.market_segment_id = q.market_segment_id)
          and (ti.id is null or (
            sp.room_type_id is not distinct from ti.room_type_id
            and sp.vehicle_route_id is not distinct from ti.vehicle_route_id
            and sp.vehicle_type_id is not distinct from ti.vehicle_type_id
            and sp.visa_service_id is not distinct from ti.visa_service_id
            and sp.menu_package_id is not distinct from ti.menu_package_id
            and sp.ticket_type_id is not distinct from ti.ticket_type_id))) as price_matches_context
      from quotation_item qi join quotation q on q.id = qi.quotation_id
      left join tour_item ti on ti.id = qi.tour_item_id
      left join tour_day td on td.id = ti.tour_day_id
      left join service_price sp on sp.id = qi.service_price_id
      left join room_type rt on rt.id = coalesce(ti.room_type_id, sp.room_type_id)
      left join hotel h on h.id = rt.hotel_id
      left join vehicle_route vr on vr.id = coalesce(ti.vehicle_route_id, sp.vehicle_route_id)
      left join visa_service vs on vs.id = coalesce(ti.visa_service_id, sp.visa_service_id)
      left join menu_package mp on mp.id = coalesce(ti.menu_package_id, sp.menu_package_id)
      left join restaurant r on r.id = mp.restaurant_id
      left join ticket_type tt on tt.id = coalesce(ti.ticket_type_id, sp.ticket_type_id)
      left join attraction a on a.id = tt.attraction_id
      left join price_contract pc on pc.id = sp.price_contract_id
      left join supplier s on s.id = coalesce(h.supplier_id, vr.supplier_id, vs.supplier_id, r.supplier_id, a.supplier_id, pc.supplier_id)
      where qi.quotation_id = any(${quotationIds}::bigint[])
      order by q.start_date, q.id, td.day_number nulls last, qi.item_order, qi.id
    `.execute(db);
    return rows;
  },

  async finance(db: Executor, ownerId: number, from: string, until: string) {
    const { rows } = await sql<CurrencyFinance>`
      select q.currency_code, sum(q.total_amount) as revenue, sum(q.total_cost_amount) as cost,
        sum(q.total_amount - q.total_cost_amount) as gross_profit, count(*)::int as quotation_count,
        case when sum(q.total_amount) > 0 then
          round(sum(q.total_amount - q.total_cost_amount) * 100 / sum(q.total_amount), 2) else null end as margin_pct
      from quotation_application a join quotation q
        on q.quotation_number = a.quotation_number and q.version_number = a.version_number
      where q.created_by = ${ownerId} and q.status = 'CONFIRMED'
        and q.deleted_at is null and q.archived_at is null
        and (q.confirmed_at at time zone 'Asia/Ho_Chi_Minh')::date >= ${from}::date
        and (q.confirmed_at at time zone 'Asia/Ho_Chi_Minh')::date < ${until}::date
      group by q.currency_code order by q.currency_code
    `.execute(db);
    return rows;
  },
};
export type WorkOverviewRepository = typeof workOverviewRepository;
