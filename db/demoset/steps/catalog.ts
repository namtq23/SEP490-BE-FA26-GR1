/* Bước 1–2: xoá dữ liệu nghiệp vụ, nạp danh mục (thị trường, đối tác, NCC, giá, thẻ dịch vụ). */
import {
  AREAS, AREA_ADDRESS, AREA_FACTOR, ATTRACTIONS, DISHES, HOTELS, RESTAURANTS, ROUTES, VEHICLE_SEATS,
  type AreaKey, type Cuisine,
} from '../data/catalog.js';
import { AFFINITY, COUNTRIES, MARKETS, PARTNERS, type MarketKey } from '../data/markets.js';
import { insertMany, log, one, round, type Client } from '../lib.js';

export const PERIOD_A = { from: '2025-01-01', to: '2026-12-31', factor: 1 };
export const PERIOD_B = { from: '2027-01-01', to: '2027-12-31', factor: 1.07 };
export interface PriceRef { id: number; net: number; unit: 'ROOM' | 'PERSON' | 'PACKAGE' }
export interface Priced { A: PriceRef; B: PriceRef }
export interface Names { vi: string; en: string; zh: string | null }

export interface Catalog {
  users: Record<string, number>;
  areas: Record<AreaKey, number>;
  markets: Record<MarketKey, number>;
  partners: Record<string, { id: number; market: MarketKey; name: string }>;
  hotels: Record<string, { id: number; stars: number; names: Names; room: { id: number; name: string; price: Priced } }>;
  restaurants: Record<string, { id: number; names: Names; lunch: { id: number; name: string; price: Priced }; dinner: { id: number; name: string; price: Priced } }>;
  attractions: Record<string, { id: number; names: Names; ticket: { id: number; price: Priced } }>;
  routes: Record<string, { id: number; names: Names; hours: number; byType: Record<number, { vt: number; price: Priced }> }>;
  vehicleTypes: Record<number, number>;
}

const KEEP = new Set([
  'administrative_area', 'app_user', 'contract_kind', 'country', 'department', 'estimate_category',
  'exchange_rate_period', 'feedback_criterion', 'permission', 'pricing_event', 'pricing_event_range', 'reference',
  'reference_history', 'role', 'role_permission', 'star_tier', 'survey_criteria', 'user_department',
  'user_permission', 'user_role', 'vehicle_region', 'vehicle_type', 'address',
]);

export async function wipe(c: Client) {
  const { rows } = await c.query(`SELECT tablename FROM pg_tables WHERE schemaname='bbk_travel'`);
  const names = rows.map((r) => r.tablename as string).filter((t) => !KEEP.has(t));
  await c.query(`TRUNCATE ${names.map((t) => `bbk_travel.${t}`).join(', ')} RESTART IDENTITY`);
  await c.query(`DELETE FROM country WHERE code <> 'VN'`);
  log(`Đã xoá ${names.length} bảng nghiệp vụ.`);
}

const conditions = {
  hotel: (stars: number) =>
    `Giá phòng/đêm đã gồm ăn sáng buffet và VAT. Nhận phòng 14:00, trả phòng 12:00. Trẻ em dưới 6 tuổi ngủ chung miễn phí, 6–11 tuổi phụ thu ăn sáng 150.000đ. ` +
    `Phụ thu cuối tuần (thứ 6, thứ 7) 10%. Huỷ trước 7 ngày không mất phí; huỷ trong vòng 3 ngày mất 100% đêm đầu.` +
    (stars >= 5 ? ' Gala tối 24/12 và 31/12 bắt buộc, phụ thu 1.200.000đ/khách.' : ''),
  restaurant: (style: Cuisine) =>
    `Giá/khách đã gồm VAT, chưa gồm đồ uống. Đặt trước tối thiểu 24 giờ. Đoàn dưới 10 khách phụ thu 15%. ` +
    (style === 'VEG' ? 'Bếp chay riêng, không dùng hành tỏi khi khách yêu cầu (báo trước 48 giờ). '
      : style === 'INDIAN' ? 'Có thực đơn Jain (không hành, tỏi, củ) khi báo trước 48 giờ. '
      : style === 'HALAL' ? 'Bếp halal có chứng nhận, không dùng rượu khi nấu. '
      : style === 'SEAFOOD' ? 'Thực đơn chủ yếu hải sản; món chay chỉ có rau xào và đậu phụ, cần báo trước. '
      : 'Thực đơn chay/halal cần báo trước 48 giờ. ') + 'Miễn phí 1 suất cho hướng dẫn viên/đoàn từ 15 khách.',
  attraction: (note?: string) =>
    `Giá vé/khách. Trẻ em dưới 1m miễn vé, 1m–1m4 giảm 50%. Người trên 60 tuổi giảm 20% khi xuất trình hộ chiếu.${note ? ` ${note}.` : ''}`,
  route: (hours: number) =>
    `Giá trọn gói theo chuyến, gồm xăng, phí cầu đường, lái xe. Thời gian chạy chuẩn ${hours} giờ; phát sinh ngoài giờ 200.000đ/giờ, sau 21:00 phụ thu 300.000đ.`,
};

export async function loadCatalog(c: Client): Promise<Catalog> {
  const users = Object.fromEntries(
    (await c.query(`SELECT id, employee_code FROM app_user`)).rows.map((r) => [r.employee_code, r.id]),
  ) as Record<string, number>;
  const areas = {} as Record<AreaKey, number>;
  for (const [k, code] of Object.entries(AREAS))
    areas[k as AreaKey] = (await one<{ id: number }>(c, `SELECT id FROM administrative_area WHERE code=$1`, [code])).id;
  const vn = (await one<{ id: number }>(c, `SELECT id FROM country WHERE code='VN'`)).id;
  await c.query(`SELECT set_config('app.user_id', $1, false)`, [String(users['QT-ADMIN'])]);

  /* Quốc gia, thị trường, độ gần */
  await insertMany(c, 'country', ['code', 'name'], COUNTRIES, '');
  const mIds = await insertMany(
    c, 'market_segment', ['code', 'name', 'description', 'markup_min', 'markup_max', 'countries', 'sort_order'],
    MARKETS.map((m, i) => [m.key, m.name, m.desc, m.markup[0], m.markup[1], m.countries, i + 1]),
  );
  const markets = Object.fromEntries(MARKETS.map((m, i) => [m.key, mIds[i]!])) as Record<MarketKey, number>;
  /* Mùa: bảng giá (price_sheet) bắt buộc chọn mùa. Phụ thu 0% để không làm lệch giá báo giá có sẵn. */
  await insertMany(c, 'season', ['code', 'name', 'start_date', 'end_date', 'priority', 'default_surcharge_pct'], [
    ['Y2026', 'Quanh năm 2026', '2026-01-01', '2026-12-31', 1, 0],
    ['Y2027', 'Quanh năm 2027', '2027-01-01', '2027-12-31', 1, 0],
  ], '');
  await insertMany(c, 'market_affinity', ['market_a', 'market_b', 'weight'], AFFINITY.map(([a, b, w]) => {
    const [x, y] = [markets[a], markets[b]].sort((p, q) => p - q);
    return [x, y, w];
  }), '');

  /* Đối tác */
  const pIds = await insertMany(c, 'partner_agent', ['code', 'name', 'country', 'contact_name', 'email', 'phone'],
    PARTNERS.map((p) => [p.code, p.name, p.country, p.contact, p.email, p.phone]));
  const partners = Object.fromEntries(PARTNERS.map((p, i) => [p.code, { id: pIds[i]!, market: p.market, name: p.name }]));

  const vehicleTypes = Object.fromEntries(
    (await c.query(`SELECT id, seat_capacity FROM vehicle_type`)).rows.map((r) => [r.seat_capacity, r.id]),
  ) as Record<number, number>;
  const regions = Object.fromEntries(
    (await c.query(`SELECT id, code FROM vehicle_region`)).rows.map((r) => [r.code, r.id]),
  ) as Record<string, number>;

  /* NCC + hợp đồng: mỗi NCC một hợp đồng năm 2025–2027 */
  let seq = 0;
  async function supplier(code: string, name: string, en: string, zh: string | null, cat: string, area: AreaKey | null, staff: string, region?: number) {
    seq++;
    const s = await one<{ id: number }>(c,
      `INSERT INTO supplier (code, name, name_en, chinese_name, service_category, tax_code, address, status, country_id, administrative_area_id, vehicle_region_id)
       VALUES ($1,$2,$3,$4,$5,$6,$7,'ACTIVE',$8,$9,$10) RETURNING id`,
      [code, name, en, zh, cat, `03${String(10000000 + seq * 7919).slice(0, 8)}`, area ? AREA_ADDRESS[area] : 'Hà Nội', vn, area ? areas[area] : null, region ?? null]);
    await c.query(`INSERT INTO supplier_contact (supplier_id, name, position, phone, email, is_primary) VALUES ($1,$2,$3,$4,$5,true)`,
      [s.id, `Phòng kinh doanh ${name}`.slice(0, 100), 'Trưởng phòng kinh doanh', `0909${String(100000 + seq).slice(-6)}`, `sales${seq}@ncc-demo.test`]);
    const k = await one<{ id: number }>(c,
      `INSERT INTO price_contract (supplier_id, recorded_by, contract_number, valid_from, valid_to, kind, note)
       VALUES ($1,$2,$3,'2025-01-01','2027-12-31','ANNUAL',$4) RETURNING id`,
      [s.id, users[staff], `HD-${code}-2025`, 'Hợp đồng nguyên tắc 3 năm, giá điều chỉnh từ 01/01/2027 (+7%).']);
    return { supplierId: s.id, contractId: k.id };
  }
  async function prices(contractId: number, staff: string, svc: Record<string, number>, net: number, unit: PriceRef['unit'], cond: string, single?: number): Promise<Priced> {
    const out = {} as Priced;
    for (const [label, p] of [['A', PERIOD_A], ['B', PERIOD_B]] as const) {
      const value = round(net * p.factor, 1000);
      const cols = Object.keys(svc);
      const row = await one<{ id: number }>(c,
        `INSERT INTO service_price (price_contract_id, updated_by, unit_price, currency_code, pricing_unit, valid_from, valid_to, conditions, is_active, single_supplement, ${cols.join(',')})
         VALUES ($1,$2,$3,'VND',$4,$5,$6,$7,true,$8,${cols.map((_, i) => `$${i + 9}`).join(',')}) RETURNING id`,
        [contractId, users[staff], value, unit, p.from, p.to, cond, single ? round(single * p.factor, 1000) : null, ...Object.values(svc)]);
      out[label] = { id: row.id, net: value, unit };
    }
    return out;
  }

  const hotels: Catalog['hotels'] = {};
  for (const h of HOTELS) {
    const { supplierId, contractId } = await supplier(`DM-KS-${h.key}`, h.name, h.en, h.zh, 'ACCOMMODATION', h.area, 'NV-LT');
    const hotel = await one<{ id: number }>(c,
      `INSERT INTO hotel (supplier_id, name, name_en, name_zh, address, star_rating, equivalent_tier) VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING id`,
      [supplierId, h.name, h.en, h.zh, AREA_ADDRESS[h.area], h.stars, h.tier ?? 'STANDARD']);
    const base = { 3: 850000, 4: 1450000, 5: 2600000 }[h.stars] * AREA_FACTOR[h.area];
    const types = h.stars === 3 ? [['Superior', 'Superior', '高级房', 2, 1], ['Deluxe', 'Deluxe', '豪华房', 2, 1.25], ['Family', 'Family', '家庭房', 4, 1.9]]
      : h.stars === 4 ? [['Superior', 'Superior', '高级房', 2, 1], ['Deluxe', 'Deluxe', '豪华房', 2, 1.25], ['Suite', 'Suite', '套房', 2, 2.1]]
      : [['Deluxe', 'Deluxe', '豪华房', 2, 1], ['Premier', 'Premier', '行政房', 2, 1.3], ['Suite', 'Suite', '套房', 2, 2.2]];
    let chosen: Catalog['hotels'][string]['room'] | null = null;
    for (const [i, [name, en, zh, occ, mul]] of types.entries()) {
      const rt = await one<{ id: number }>(c,
        `INSERT INTO room_type (hotel_id, name, name_en, name_zh, max_occupancy, bed_type) VALUES ($1,$2,$3,$4,$5,$6) RETURNING id`,
        [hotel.id, name, en, zh, occ, occ === 4 ? '2 giường đôi' : 'Double/Twin']);
      const net = round(base * (mul as number), 10000);
      const price = await prices(contractId, 'NV-LT', { room_type_id: rt.id }, net, 'ROOM', conditions.hotel(h.stars), net * 0.8);
      if (i === (h.stars === 3 ? 0 : 1)) chosen = { id: rt.id, name: name as string, price };
    }
    hotels[h.key] = { id: hotel.id, stars: h.stars, names: { vi: h.name, en: h.en, zh: h.zh }, room: chosen! };
  }

  const restaurants: Catalog['restaurants'] = {};
  const tagRows: unknown[][] = [];
  const tag = (type: string, id: number, spec: string, evidence: string) => {
    const suggested = spec.endsWith('?');
    tagRows.push([type, id, spec.replace('?', ''), suggested ? 'AI' : 'MANUAL', suggested ? 'SUGGESTED' : 'CONFIRMED',
      suggested ? `AI đọc thực đơn: ${evidence}` : null, suggested ? null : users['QL-NH'], suggested ? null : '2026-06-01 10:00+07']);
  };
  for (const rd of RESTAURANTS) {
    const { supplierId, contractId } = await supplier(`DM-NH-${rd.key}`, rd.name, rd.en, rd.zh, 'DINING', rd.area, 'NV-NH');
    const rest = await one<{ id: number }>(c,
      `INSERT INTO restaurant (supplier_id, name, name_en, name_zh, address, cuisine_type, status) VALUES ($1,$2,$3,$4,$5,$6,'ACTIVE') RETURNING id`,
      [supplierId, rd.name, rd.en, rd.zh, AREA_ADDRESS[rd.area], rd.cuisine]);
    const dishes = DISHES[rd.style];
    const extra = rd.key === 'HN-R7' ? ['Quầy món chay riêng: đậu hũ, rau củ, nấm (không dùng mỡ động vật)'] : [];
    const menus: { id: number; name: string; price: Priced }[] = [];
    for (const [meal, label, items, mul] of [['LUNCH', 'Set A trưa', dishes.lunch, 1], ['DINNER', 'Set B tối', dishes.dinner, 1.15]] as const) {
      const all = [...items, ...extra];
      const mp = await one<{ id: number }>(c,
        `INSERT INTO menu_package (restaurant_id, name, name_en, meal_type, menu_content, minimum_guests, menu_items, is_active)
         VALUES ($1,$2,$3,$4,$5,6,$6,true) RETURNING id`,
        [rest.id, label, label === 'Set A trưa' ? 'Set A Lunch' : 'Set B Dinner', meal, all.join(', '),
          JSON.stringify({ minPax: 6, maxPax: 60, items: all.map((name) => ({ name })) })]);
      const price = await prices(contractId, 'NV-NH', { menu_package_id: mp.id }, round(rd.price * AREA_FACTOR[rd.area] * mul, 5000), 'PERSON', conditions.restaurant(rd.style));
      menus.push({ id: mp.id, name: label, price });
    }
    restaurants[rd.key] = { id: rest.id, names: { vi: rd.name, en: rd.en, zh: rd.zh }, lunch: menus[0]!, dinner: menus[1]! };
    for (const t of rd.tags) tag('RESTAURANT', rest.id, t, `${rd.cuisine}: ${dishes.lunch.slice(0, 3).join(', ')}`);
  }
  // Nhà hàng chưa có thẻ nhưng thực đơn có quầy chay → để demo "AI gợi ý thẻ".

  const attractions: Catalog['attractions'] = {};
  for (const a of ATTRACTIONS) {
    const { supplierId, contractId } = await supplier(`DM-DT-${a.key}`, a.name, a.en, a.zh, 'ATTRACTION', a.area, 'NV-NH');
    const at = await one<{ id: number }>(c,
      `INSERT INTO attraction (supplier_id, name, name_en, name_zh, address, status) VALUES ($1,$2,$3,$4,$5,'ACTIVE') RETURNING id`,
      [supplierId, a.name, a.en, a.zh, AREA_ADDRESS[a.area]]);
    const tt = await one<{ id: number }>(c,
      `INSERT INTO ticket_type (attraction_id, name, name_en, eligibility_conditions) VALUES ($1,'Vé người lớn','Adult ticket',$2) RETURNING id`,
      [at.id, a.note ?? null]);
    const price = await prices(contractId, 'NV-NH', { ticket_type_id: tt.id }, a.price, 'PERSON', conditions.attraction(a.note));
    if (a.price > 0) {
      // Vé trẻ em để ẩn: AI giả lập (fake-plan.ts) chọn cả vé người lớn lẫn trẻ em của cùng điểm → lỗi DUPLICATE, không ước được giá.
      const child = await one<{ id: number }>(c,
        `INSERT INTO ticket_type (attraction_id, name, name_en, eligibility_conditions, is_active) VALUES ($1,'Vé trẻ em','Child ticket','Trẻ em cao 1m–1m4',false) RETURNING id`, [at.id]);
      await prices(contractId, 'NV-NH', { ticket_type_id: child.id }, round(a.price / 2, 1000), 'PERSON', conditions.attraction(a.note));
    }
    attractions[a.key] = { id: at.id, names: { vi: a.name, en: a.en, zh: a.zh }, ticket: { id: tt.id, price } };
    for (const t of a.tags) tag('ATTRACTION', at.id, t, a.note ?? a.name);
  }

  const routes: Catalog['routes'] = {};
  const transport: Record<string, { contractId: number; supplierId: number }> = {};
  for (const [reg, code, name, en] of [['N', 'NORTH', 'Công ty Vận tải Bắc Hành', 'Bac Hanh Transport'], ['C', 'CENTRAL', 'Công ty Vận tải Sông Hàn', 'Song Han Transport'], ['S', 'SOUTH', 'Công ty Vận tải Phương Nam', 'Phuong Nam Transport']] as const) {
    transport[reg] = await supplier(`DM-XE-${code}`, name, en, null, 'TRANSPORT', null, 'NV-XV', regions[code]);
  }
  for (const v of ROUTES) {
    const t = transport[v.region]!;
    const vr = await one<{ id: number }>(c,
      `INSERT INTO vehicle_route (supplier_id, name, name_en, origin, destination, distance_km, standard_hours) VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING id`,
      [t.supplierId, v.name, v.en, v.origin, v.destination, v.km, v.hours]);
    const byType: Catalog['routes'][string]['byType'] = {};
    for (const seats of VEHICLE_SEATS) {
      const perKm = { 16: 18000, 29: 26000, 45: 35000 }[seats];
      const min = { 16: 1200000, 29: 1800000, 45: 2500000 }[seats];
      const net = round(Math.max(min, v.km * perKm * (v.hours >= 8 ? 1.6 : 1)), 50000);
      const price = await prices(t.contractId, 'NV-XV', { vehicle_route_id: vr.id, vehicle_type_id: vehicleTypes[seats]! }, net, 'PACKAGE', conditions.route(v.hours));
      byType[seats] = { vt: vehicleTypes[seats]!, price };
    }
    routes[v.key] = { id: vr.id, names: { vi: v.name, en: v.en, zh: null }, hours: v.hours, byType };
  }

  await insertMany(c, 'service_tag', ['target_type', 'target_id', 'tag', 'source', 'status', 'evidence', 'decided_by', 'decided_at'], tagRows, '');

  /* Visa (nguồn VISA_NOTE cho hỏi đáp AI) */
  const visaTypes = await insertMany(c, 'visa_type', ['code', 'name', 'description'], [
    ['EVISA', 'Thị thực điện tử (e-visa)', 'Cấp online, tối đa 90 ngày, nhập cảnh nhiều lần'],
    ['VOA', 'Thị thực nhận tại cửa khẩu', 'Cần công văn nhập cảnh trước'],
  ]);
  const visa = await supplier('DM-VS-01', 'Công ty Dịch vụ Xuất nhập cảnh Á Châu', 'A Chau Visa Service', null, 'VISA', 'HN', 'NV-XV');
  const visaNotes: [string, string, number, string][] = [
    ['E-visa 90 ngày cho khách Ấn Độ', 'IN', 3, 'Hồ sơ: ảnh hộ chiếu còn hạn tối thiểu 6 tháng, ảnh chân dung 4x6 nền trắng. Nộp trước ngày đi tối thiểu 7 ngày làm việc; mùa cao điểm tháng 10–12 xử lý 5 ngày. Khách Ấn Độ không được miễn thị thực.'],
    ['E-visa 90 ngày cho khách Trung Quốc', 'CN', 3, 'Hộ chiếu phổ thông còn hạn 6 tháng. Đoàn trên 20 khách nộp theo danh sách, xử lý 3 ngày làm việc. Hộ chiếu có trang in đường chín đoạn không được đóng dấu: cấp thị thực rời.'],
    ['E-visa cho khách Đài Loan', 'TW', 3, 'Cần ảnh hộ chiếu và ảnh chân dung. Thị thực rời; xử lý 3 ngày làm việc.'],
    ['Thị thực cho khách Malaysia, Singapore', 'MY', 0, 'Công dân Malaysia và Singapore được miễn thị thực 30 ngày theo hiệp định ASEAN; ở quá 30 ngày cần e-visa.'],
    ['Miễn thị thực 45 ngày cho khách Hàn Quốc, Nhật Bản', 'KR', 0, 'Công dân Hàn Quốc, Nhật Bản được miễn thị thực đơn phương 45 ngày, hộ chiếu còn hạn 6 tháng.'],
  ];
  for (const [nameV, cc, days, notes] of visaNotes) {
    const country = await one<{ id: number }>(c, `SELECT id FROM country WHERE code=$1`, [cc]);
    await c.query(`INSERT INTO visa_service (supplier_id, visa_type_id, name, country, country_id, processing_days, process_notes) VALUES ($1,$2,$3,$4,$5,$6,$7)`,
      [visa.supplierId, visaTypes[0], nameV, cc, country.id, days || null, notes]);
  }

  /* Form feedback dùng chung */
  await c.query(`INSERT INTO feedback_form (source, form_url, prefill_url, updated_by) VALUES
    ('GOOGLE_FORM','https://docs.google.com/forms/d/e/DEMOSET-FORM/viewform','https://docs.google.com/forms/d/e/DEMOSET-FORM/viewform?entry.1=MATOUR',$1),
    ('WENJUANXING','https://www.wjx.cn/vm/demoset.aspx','https://www.wjx.cn/vm/demoset.aspx?tour=MATOUR',$1)`, [users['SALE-01']]);

  log(`Danh mục: ${HOTELS.length} khách sạn, ${RESTAURANTS.length} nhà hàng, ${ATTRACTIONS.length} điểm, ${ROUTES.length} tuyến xe, ${tagRows.length} thẻ, ${MARKETS.length} thị trường, ${PARTNERS.length} đối tác.`);
  return { users, areas, markets, partners, hotels, restaurants, attractions, routes, vehicleTypes };
}
