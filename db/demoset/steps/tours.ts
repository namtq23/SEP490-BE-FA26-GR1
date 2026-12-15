/* Tour mẫu, bản sao QG- cho báo giá, và dựng dòng báo giá từ giá trong kho (giống luồng tạo báo giá từ tour). */
import { TEMPLATES, type TemplateDef } from '../data/templates.js';
import type { EntityRef } from '../gen/feedback.js';
import { insertMany, one, type Client } from '../lib.js';
import type { Catalog, PriceRef, Priced } from './catalog.js';

export const RATE = 25400; // tỷ giá VND/USD của dev seed (exchange_rate_period)

interface ItemSpec {
  day: number;
  order: number;
  description: string;
  category: 'ACCOMMODATION' | 'DINING' | 'ATTRACTION' | 'TRANSPORT';
  col: 'room_type_id' | 'menu_package_id' | 'ticket_type_id' | 'vehicle_route_id';
  serviceId: number;
  vehicleSeats?: number;
  meals: string[];
  unit: 'ROOM' | 'PERSON' | 'PACKAGE';
  price: Priced | ((seats: number) => Priced);
  entity: EntityRef;
}
export interface TemplateRow { id: number; code: string; def: TemplateDef; items: ItemSpec[] }

export const seatsFor = (pax: number) => (pax <= 14 ? 16 : pax <= 27 ? 29 : 45);

function itemsOf(cat: Catalog, t: TemplateDef): ItemSpec[] {
  const out: ItemSpec[] = [];
  t.days.forEach((d, i) => {
    const day = i + 1;
    let order = 0;
    const push = (x: Omit<ItemSpec, 'day' | 'order'>) => out.push({ ...x, day, order: ++order });
    for (const v of d.v) {
      const r = cat.routes[v]!;
      push({ description: `Xe 29 chỗ: ${r.names.vi}`, category: 'TRANSPORT', col: 'vehicle_route_id', serviceId: r.id, vehicleSeats: 29, meals: [], unit: 'PACKAGE',
        price: (seats: number) => r.byType[seats]!.price, entity: { key: v, type: 'VEHICLE_ROUTE', day, names: { ...r.names, en: r.names.en } } });
    }
    for (const a of d.a) {
      const x = cat.attractions[a]!;
      push({ description: `Vé tham quan: ${x.names.vi}`, category: 'ATTRACTION', col: 'ticket_type_id', serviceId: x.ticket.id, meals: [], unit: 'PERSON', price: x.ticket.price,
        entity: { key: a, type: 'ATTRACTION', day, names: x.names } });
    }
    for (const [key, meal] of [[d.l, 'L'], [d.d, 'D']] as const) {
      if (!key) continue;
      const x = cat.restaurants[key]!;
      const menu = meal === 'L' ? x.lunch : x.dinner;
      push({ description: `${meal === 'L' ? 'Ăn trưa' : 'Ăn tối'}: ${x.names.vi} – ${menu.name}`, category: 'DINING', col: 'menu_package_id', serviceId: menu.id, meals: [meal], unit: 'PERSON', price: menu.price,
        entity: { key, type: 'RESTAURANT', day, names: x.names } });
    }
    if (d.h) {
      const x = cat.hotels[d.h]!;
      push({ description: `Khách sạn: ${x.names.vi} – phòng ${x.room.name}`, category: 'ACCOMMODATION', col: 'room_type_id', serviceId: x.room.id, meals: ['B'], unit: 'ROOM', price: x.room.price,
        entity: { key: d.h, type: 'HOTEL', day, names: x.names } });
    }
  });
  return out;
}

/** Ghi một tour (mẫu hoặc bản sao) cùng ngày + dòng dịch vụ; trả về id dòng theo thứ tự items. */
async function writeTour(c: Client, cat: Catalog, t: TemplateDef, code: string, createdBy: number, status: string, items: ItemSpec[], seats: number, pax: number, requestId: number | null) {
  const tour = await one<{ id: number }>(c,
    `INSERT INTO tour (code, name, duration_days, status, description, created_by, tour_request_id) VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING id`,
    [code, t.name, t.days.length, status, t.desc, createdBy, requestId]);
  const dayIds = await insertMany(c, 'tour_day', ['tour_id', 'day_number', 'title', 'description', 'administrative_area_id', 'nights'],
    t.days.map((d, i) => [tour.id, i + 1, d.title, d.desc, cat.areas[d.area], d.h ? 1 : 0]));
  const rooms = Math.ceil(pax / 2);
  const itemIds = await insertMany(c, 'tour_item',
    ['tour_day_id', 'item_order', 'description', 'service_category', 'room_type_id', 'menu_package_id', 'ticket_type_id', 'vehicle_route_id', 'vehicle_type_id', 'quantity', 'unit', 'meals'],
    items.map((it) => [dayIds[it.day - 1], it.order, it.description.replace('Xe 29 chỗ', `Xe ${seats} chỗ`), it.category,
      it.col === 'room_type_id' ? it.serviceId : null, it.col === 'menu_package_id' ? it.serviceId : null,
      it.col === 'ticket_type_id' ? it.serviceId : null, it.col === 'vehicle_route_id' ? it.serviceId : null,
      it.col === 'vehicle_route_id' ? cat.vehicleTypes[seats] : null,
      it.unit === 'ROOM' ? rooms : it.unit === 'PERSON' ? pax : 1, it.unit, it.meals]));
  return { tourId: tour.id, itemIds };
}

export async function loadTemplates(c: Client, cat: Catalog): Promise<Record<string, TemplateRow>> {
  const out: Record<string, TemplateRow> = {};
  for (const t of TEMPLATES) {
    const items = itemsOf(cat, t);
    const { tourId } = await writeTour(c, cat, t, `TMP-${t.key}`, cat.users[t.seller]!, 'ACTIVE', items, 29, 20, null);
    const code = `TM-${String(tourId).padStart(4, '0')}`;
    await c.query(`UPDATE tour SET code=$2 WHERE id=$1`, [tourId, code]);
    out[t.key] = { id: tourId, code, def: t, items };
  }
  return out;
}

export interface QuoteInput {
  template: TemplateRow;
  partnerId: number;
  marketId: number;
  sellerId: number;
  start: string;
  pax: number;
  markup: number;
  number: string;
  period: 'A' | 'B';
  createdAt?: string; // null = now()
  validUntil: string;
  pricingDate?: string;
  noShopping?: boolean;
  requestId?: number | null;
  nonce: string;
}
/** Tạo bản sao QG-<mẫu>-<nonce> + báo giá DRAFT + dòng giá. Trả id báo giá, id tour sao, thực thể chuyến đi. */
export async function createQuotation(c: Client, cat: Catalog, q: QuoteInput) {
  const seats = seatsFor(q.pax);
  const { tourId, itemIds } = await writeTour(c, cat, q.template.def, `QG-${q.template.id}-${q.nonce}`, q.sellerId, 'DRAFT', q.template.items, seats, q.pax, q.requestId ?? null);
  const end = new Date(Date.parse(`${q.start}T00:00:00Z`) + (q.template.def.days.length - 1) * 86_400_000).toISOString().slice(0, 10);
  const quote = await one<{ id: number }>(c,
    `INSERT INTO quotation (tour_id, partner_agent_id, market_segment_id, created_by, quotation_number, start_date, end_date, paying_guest_count, foc_guest_count,
       currency_code, exchange_rate_base_currency, exchange_rate, markup_percent, is_no_shopping, valid_until, created_at, pricing_date)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,0,'USD','VND',$9,$10,$11,$12,COALESCE($13::timestamptz, now()),COALESCE($14::date, CURRENT_DATE)) RETURNING id`,
    [tourId, q.partnerId, q.marketId, q.sellerId, q.number, q.start, end, q.pax, RATE, q.markup, q.noShopping ?? false, q.validUntil, q.createdAt ?? null, q.pricingDate ?? null]);
  const rate = Number((1 / RATE).toFixed(12));
  const rooms = Math.ceil(q.pax / 2);
  const rows = q.template.items.map((it, i) => {
    const pr: PriceRef = (typeof it.price === 'function' ? it.price(seats) : it.price)[q.period];
    const qty = it.unit === 'ROOM' ? rooms : it.unit === 'PERSON' ? q.pax : 1;
    const cost = Number((pr.net * rate).toFixed(6));
    const sale = Number((cost * (1 + q.markup / 100)).toFixed(6));
    return [quote.id, itemIds[i], pr.id, i + 1, it.description.replace('Xe 29 chỗ', `Xe ${seats} chỗ`).slice(0, 200), 'SERVICE', 'REPOSITORY', qty, pr.unit, 1, 0, qty, qty,
      pr.net, 'VND', rate, cost, sale, 'USD', true, cost, 'AUTO'];
  });
  await insertMany(c, 'quotation_item',
    ['quotation_id', 'tour_item_id', 'service_price_id', 'item_order', 'name', 'item_type', 'price_source', 'quantity', 'unit', 'occurrence_count', 'supplier_foc_quantity',
      'cost_quantity', 'sale_quantity', 'source_unit_price', 'source_currency_code', 'conversion_rate', 'cost_unit_price', 'unit_price', 'currency_code', 'is_applied', 'base_cost_unit_price', 'foc_mode'],
    rows, '');
  // Ghim giá vào dòng tour sao (như linkPrice của app).
  await c.query(`UPDATE tour_item ti SET service_price_id = qi.service_price_id FROM quotation_item qi WHERE qi.tour_item_id = ti.id AND qi.quotation_id = $1`, [quote.id]);
  const entities = q.template.items.map((it) => it.entity);
  return { quotationId: quote.id, tourId, end, entities };
}
