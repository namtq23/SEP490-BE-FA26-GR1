import { sql } from 'kysely';
import type { Executor } from '../../db/database.js';

/**
 * Giá công bố (không HĐ) đang hiệu lực hôm nay cho mỗi vé: ưu tiên giá áp mọi phân khúc,
 * rồi NET thấp nhất (DISTINCT ON — một truy vấn cho cả danh sách).
 */
async function publishedPrices(db: Executor, ticketIds: number[]) {
  if (ticketIds.length === 0) return new Map<number, PublishedPrice>();
  const res = await sql<PublishedPrice & { ticketTypeId: number }>`
    SELECT DISTINCT ON (ticket_type_id)
      ticket_type_id AS "ticketTypeId", id AS "servicePriceId", net_price AS "netPrice",
      currency_code AS "currencyCode", pricing_unit AS "pricingUnit",
      valid_from AS "validFrom", valid_to AS "validTo"
    FROM bbk_travel.service_price
    WHERE ticket_type_id IN (${sql.join(ticketIds)}) AND price_contract_id IS NULL AND is_active
      AND valid_from <= CURRENT_DATE AND CURRENT_DATE <= valid_to
    ORDER BY ticket_type_id, (market_segment_id IS NOT NULL), net_price, id`.execute(db);
  return new Map(res.rows.map(({ ticketTypeId, ...p }) => [ticketTypeId, p]));
}

interface PublishedPrice {
  servicePriceId: number;
  netPrice: number;
  currencyCode: string;
  pricingUnit: string;
  validFrom: string;
  validTo: string;
}

export async function withPrices<T extends { id: number }>(db: Executor, tickets: T[]) {
  const prices = await publishedPrices(
    db,
    tickets.map((t) => t.id),
  );
  return tickets.map((t) => ({
    ...t,
    serviceRef: `TICKET:${t.id}`,
    currentPublishedPrice: prices.get(t.id) ?? null,
  }));
}
