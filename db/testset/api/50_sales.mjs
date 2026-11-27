/* eslint-disable no-console -- script dòng lệnh */
// TESTSET 50 — Bộ 4+5: đối tác, yêu cầu tour, tour, báo giá, đoàn. Dữ liệu HƯ CẤU.
// Tạo QUA API THẬT (như người dùng bấm trên UI) để mọi số do app tự tính: giá vốn/bán, FOC, phụ thu, tổng, trạng thái.
// Chỉ ĐỌC DB để tra id dịch vụ/tỉnh/phân khúc. Cần API chạy (TESTSET_API_URL, mặc định http://localhost:3000/api/v1)
// và bộ 0–3 đã nạp. Chạy lại: thấy TS-AG-01 thì bỏ qua. Gỡ: db/testset/sql/50_sales_down.sql.
// Thu quyền gửi thẳng (quotation.send_direct) của SALE-02 để có luồng Tổng quản duyệt; file down trả lại quyền.
import { api, db, idByCode, one, userId } from './_lib.mjs';

// ------------------------------------------------------------------ Tra id (chỉ đọc DB)
const area = (code) => idByCode('administrative_area', code);
const segment = (code) => idByCode('market_segment', code);
const starTier = (code) => idByCode('star_tier', code);
const room = async (sup, name) => ({
  category: 'ACCOMMODATION',
  id: await one(
    `SELECT rt.id FROM bbk_travel.room_type rt JOIN bbk_travel.hotel h ON h.id = rt.hotel_id
       JOIN bbk_travel.supplier s ON s.id = h.supplier_id WHERE s.code = $1 AND rt.name = $2`,
    [sup, name],
    `phòng ${sup}/${name}`,
  ),
});
const menu = async (sup, name) => ({
  category: 'DINING',
  id: await one(
    `SELECT m.id FROM bbk_travel.menu_package m JOIN bbk_travel.restaurant r ON r.id = m.restaurant_id
       JOIN bbk_travel.supplier s ON s.id = r.supplier_id WHERE s.code = $1 AND m.name = $2`,
    [sup, name],
    `suất ăn ${sup}/${name}`,
  ),
});
const ticket = async (sup, name) => ({
  category: 'ATTRACTION',
  id: await one(
    `SELECT t.id FROM bbk_travel.ticket_type t JOIN bbk_travel.attraction a ON a.id = t.attraction_id
       JOIN bbk_travel.supplier s ON s.id = a.supplier_id WHERE s.code = $1 AND t.name = $2`,
    [sup, name],
    `vé ${sup}/${name}`,
  ),
});
const route = async (sup, name, seats) => ({
  category: 'TRANSPORT',
  id: await one(
    `SELECT r.id FROM bbk_travel.vehicle_route r JOIN bbk_travel.supplier s ON s.id = r.supplier_id
      WHERE s.code = $1 AND r.name = $2`,
    [sup, `${name} – xe ${seats} chỗ`],
    `tuyến ${sup}/${name} ${seats} chỗ`,
  ),
  vehicleTypeId: await one('SELECT id FROM bbk_travel.vehicle_type WHERE seat_capacity = $1 ORDER BY id LIMIT 1', [seats], `xe ${seats} chỗ`),
});
/** Một dòng dịch vụ trong ngày tour. */
const item = (description, resource, meals) => ({
  description,
  serviceCategory: resource.category,
  quantity: null,
  unit: null,
  resource,
  ...(meals ? { meals } : {}),
});

// ------------------------------------------------------------------ Dữ liệu
const PARTNERS = [
  { code: 'TS-AG-01', name: 'Hoa Mỹ Lữ Hành (華美旅行社)', country: 'Đài Loan', contactName: 'Lâm Mỹ Linh (林美玲)', phone: '+886 2 0000 0101', email: 'tour@huamei.example.com' },
  { code: 'TS-AG-02', name: 'Đài Trung Tinh Quang Travel (台中星光旅遊)', country: 'Đài Loan', contactName: 'Trần Chí Hào (陳志豪)', phone: '+886 4 0000 0202', email: 'group@xingguang.example.com' },
  { code: 'TS-AG-03', name: 'Quảng Châu Thiên Hành Quốc Lữ (广州天行国旅)', country: 'Trung Quốc', contactName: 'Vương Tĩnh (王静)', phone: '+86 20 0000 0303', email: 'outbound@tianxing.example.com' },
  { code: 'TS-AG-04', name: 'Hương Giang Hoàn Cầu Tours (香江環球旅遊)', country: 'Hồng Kông', contactName: 'Hoàng Gia Vĩ (黃家偉)', phone: '+852 0000 0404', email: 'asia@globaltours.example.com' },
  { code: 'TS-AG-05', name: 'Áo Môn Kim Liên Lữ Du (澳門金蓮旅遊)', country: 'Macao', contactName: 'Lý Văn Kiệt (李文傑)', phone: '+853 0000 0505', email: 'info@jinlian.example.com' },
];

const EMAIL_YC01 = `您好，
我們是華美旅行社，明年三月計劃組團前往峴港、會安，四天三夜，約20位成人，另加1位領隊。
希望入住四星級酒店（海景房優先），行程包含巴拿山纜車、會安古鎮一日遊，餐食以海鮮為主。
預算每人約 650 美元（不含機票）。請提供報價，謝謝！
林美玲 敬上`;

async function main() {
  await db.connect();
  const { rows } = await db.query(
    `SELECT (SELECT count(*) FROM bbk_travel.partner_agent WHERE code LIKE 'TS-AG-%')::int AS partners,
            (SELECT count(*) FROM bbk_travel.quotation q JOIN bbk_travel.partner_agent pa ON pa.id = q.partner_agent_id
              WHERE pa.code LIKE 'TS-AG-%')::int AS quotes`,
  );
  // Xong trọn = 5 đối tác + 11 bản báo giá (Q1–Q10, Q7 có v2). Dở dang (lần chạy trước lỗi giữa chừng) → báo lỗi.
  if (rows[0].partners === PARTNERS.length && rows[0].quotes === 11) return console.log('  Bộ 4+5 (TS-AG-*) đã có — bỏ qua');
  if (rows[0].partners > 0)
    throw new Error(`Bộ 4+5 dở dang (${rows[0].partners} đối tác, ${rows[0].quotes} báo giá) — chạy 50_sales_down.sql hoặc down trước`);
  if ((await db.query("SELECT 1 FROM bbk_travel.supplier WHERE code = 'TS-XE-01'")).rowCount === 0)
    throw new Error('Chưa có bộ 1–3 — chạy node scripts/db-testset.mjs up');

  // 0. SALE-02 không được gửi thẳng → báo giá của SALE-02 phải qua Tổng quản duyệt.
  const sale02 = await userId('SALE-02');
  await api('admin@bbk.local', 'PUT', `/users/${sale02}/permissions`, {
    overrides: [{ code: 'quotation.send_direct', effect: 'REVOKE' }],
  });
  console.log('  SALE-02: thu quyền quotation.send_direct');

  // 1. Đối tác.
  const ag = {};
  for (const p of PARTNERS) ag[p.code] = (await api('sale01@bbk.local', 'POST', '/partners', p)).id;
  console.log(`  ${PARTNERS.length} đối tác`);

  // 2. Yêu cầu tour.
  const seg = { TW: await segment('TW'), CN: await segment('CN'), HKMO: await segment('HKMO') };
  const A = {
    DN: await area('DA-NANG'), HN: await area('HA-NOI'), QN: await area('QUANG-NINH'),
    KH: await area('KHANH-HOA'), AG: await area('AN-GIANG'),
  };
  const st4 = await starTier('4_STD');
  const st5 = await starTier('5_INTL');
  const REQUESTS = [
    { partnerAgentId: ag['TS-AG-01'], requestCode: 'TS-YC-01', startDate: '2027-03-10', endDate: '2027-03-13', nights: 3,
      adultCount: 20, childCount: 0, guideCount: 1, areaIds: [A.DN], starTierId: st4, marketSegmentId: seg.TW,
      budgetPerPerson: 650, budgetCurrency: 'USD', sourceText: EMAIL_YC01,
      requirements: 'KS 4★ ưu tiên hướng biển; cáp treo Đỉnh Mây; Hội An trọn ngày; ăn hải sản.' },
    { partnerAgentId: ag['TS-AG-01'], requestCode: 'TS-YC-02', startDate: '2027-03-08', endDate: '2027-03-12', nights: 4,
      adultCount: 15, childCount: 0, guideCount: 1, areaIds: [A.HN, A.QN], starTierId: st5, marketSegmentId: seg.TW,
      budgetPerPerson: 800, budgetCurrency: 'USD', requirements: 'Hà Nội – Hạ Long 5N4Đ, có du thuyền ngày và show Ký Ức Phố Cổ.' },
    { partnerAgentId: ag['TS-AG-02'], requestCode: 'TS-YC-03', startDate: '2026-12-15', endDate: '2026-12-18', nights: 3,
      adultCount: 28, childCount: 2, guideCount: 2, areaIds: [A.KH], marketSegmentId: seg.TW,
      requirements: 'Nha Trang biển đảo cuối năm, 30 khách, cần tour 3 đảo.' },
    { partnerAgentId: ag['TS-AG-03'], requestCode: 'TS-YC-04', startDate: '2027-03-25', endDate: '2027-03-27', nights: 2,
      adultCount: 25, childCount: 0, guideCount: 1, areaIds: [A.DN], marketSegmentId: seg.CN,
      requirements: 'Đà Nẵng 3N2Đ, khách Quảng Châu, giá tiết kiệm.' },
    { partnerAgentId: ag['TS-AG-04'], requestCode: 'TS-YC-05', startDate: '2027-03-22', endDate: '2027-03-25', nights: 3,
      adultCount: 18, childCount: 0, guideCount: 1, areaIds: [A.HN, A.QN], marketSegmentId: seg.HKMO,
      requirements: 'Hà Nội – Hạ Long 4N3Đ, khách Hồng Kông, muốn ở 1 đêm Hạ Long.' },
    { partnerAgentId: ag['TS-AG-01'], requestCode: 'TS-YC-06', startDate: '2027-04-15', endDate: '2027-04-18', nights: 3,
      adultCount: 12, childCount: 0, guideCount: 1, areaIds: [A.AG], starTierId: st5, marketSegmentId: seg.TW,
      requirements: 'Phú Quốc nghỉ dưỡng 4N3Đ, villa có hồ bơi. (Chưa lập tour)' },
  ];
  const yc = {};
  for (const r of REQUESTS) yc[r.requestCode] = (await api('sale01@bbk.local', 'POST', '/tour-requests', r)).id;
  console.log(`  ${REQUESTS.length} yêu cầu tour`);

  // 3. Tour (mỗi tour gắn một yêu cầu; dịch vụ lấy từ bộ 1–3).
  const sb = (seats) => route('TS-XE-01', 'Đón/tiễn sân bay Đà Nẵng', seats);
  const nb = (seats) => route('TS-XE-02', 'Đón/tiễn sân bay Nội Bài', seats);
  const TOURS = [
    { key: 'T01', yc: 'TS-YC-01', by: 'sale01@bbk.local', name: 'Đà Nẵng – Hội An – Đỉnh Mây 4N3Đ',
      description: 'Biển Mỹ Khê, cáp treo Đỉnh Mây, phố cổ Hội An. Khách sạn 4★ hướng biển.',
      days: [
        { title: 'Đón sân bay – Đà Nẵng', areas: [A.DN], nights: 1, items: [
          item('Đón sân bay Đà Nẵng', await sb(29)),
          item('Ăn tối hải sản', await menu('TS-NH-01', 'Set B tối'), ['D']),
          item('Nghỉ đêm Biển Ngọc', await room('TS-KS-01', 'Deluxe hướng biển'), ['B'])] },
        { title: 'Khu du lịch Đỉnh Mây', areas: [A.DN], nights: 1, items: [
          item('Xe đi Đỉnh Mây khứ hồi', await route('TS-XE-01', 'Đà Nẵng – Đỉnh Mây khứ hồi', 29)),
          item('Vé cáp treo Đỉnh Mây', await ticket('TS-CD-01', 'Vé người lớn')),
          item('Ăn trưa', await menu('TS-NH-01', 'Set A trưa'), ['L']),
          item('Nghỉ đêm Biển Ngọc', await room('TS-KS-01', 'Deluxe hướng biển'), ['B'])] },
        { title: 'Hội An trọn ngày', areas: [A.DN], nights: 1, items: [
          item('Xe Đà Nẵng – Hội An trọn ngày', await route('TS-XE-01', 'Đà Nẵng – Hội An trọn ngày', 29)),
          item('Bảo tàng Gốm Cổ', await ticket('TS-CD-05', 'Vé người lớn')),
          item('Ăn tối hải sản cao cấp', await menu('TS-NH-01', 'Set hải sản cao cấp'), ['D']),
          item('Nghỉ đêm Biển Ngọc', await room('TS-KS-01', 'Deluxe hướng biển'), ['B'])] },
        { title: 'Tiễn sân bay', areas: [A.DN], nights: 0, items: [item('Tiễn sân bay Đà Nẵng', await sb(29))] },
      ] },
    { key: 'T02', yc: 'TS-YC-02', by: 'sale01@bbk.local', name: 'Hà Nội – Hạ Long 5N4Đ',
      description: 'Phố cổ Hà Nội, show Ký Ức Phố Cổ, du thuyền vịnh, 2 đêm Hạ Long.',
      days: [
        { title: 'Đón Nội Bài – Hà Nội', areas: [A.HN], nights: 1, items: [
          item('Đón sân bay Nội Bài', await nb(29)),
          item('Ăn tối món Hoa', await menu('TS-NH-03', 'Set Quảng Đông 8 món'), ['D']),
          item('Nghỉ đêm Hà Nội', await room('TS-KS-04', 'Deluxe'), ['B'])] },
        { title: 'City tour Hà Nội', areas: [A.HN], nights: 1, items: [
          item('Xe city tour Hà Nội', await route('TS-XE-02', 'City tour Hà Nội trọn ngày', 29)),
          item('Ăn trưa phố cổ', await menu('TS-NH-03', 'Set trưa phố cổ'), ['L']),
          item('Show Ký Ức Phố Cổ', await ticket('TS-CD-03', 'Ghế tiêu chuẩn')),
          item('Nghỉ đêm Hà Nội', await room('TS-KS-04', 'Deluxe'), ['B'])] },
        { title: 'Hà Nội – Hạ Long – du thuyền', areas: [A.HN, A.QN], nights: 1, items: [
          item('Xe Hà Nội – Hạ Long', await route('TS-XE-02', 'Hà Nội – Hạ Long một chiều', 29)),
          item('Du thuyền ngày', await ticket('TS-CD-02', 'Du thuyền ngày – người lớn')),
          item('Ăn tối buffet', await menu('TS-NH-04', 'Buffet tối cao cấp'), ['D']),
          item('Nghỉ đêm Hạ Long', await room('TS-KS-03', 'Deluxe hướng vịnh'), ['B'])] },
        { title: 'Tự do Hạ Long', areas: [A.QN], nights: 1, items: [
          item('Ăn trưa buffet', await menu('TS-NH-04', 'Buffet trưa hải sản'), ['L']),
          item('Nghỉ đêm Hạ Long', await room('TS-KS-03', 'Deluxe hướng vịnh'), ['B'])] },
        { title: 'Hạ Long – Nội Bài', areas: [A.QN, A.HN], nights: 0, items: [
          item('Xe Hạ Long – Hà Nội', await route('TS-XE-02', 'Hà Nội – Hạ Long một chiều', 29)),
          item('Tiễn sân bay Nội Bài', await nb(29))] },
      ] },
    { key: 'T03', yc: 'TS-YC-03', by: 'sale01@bbk.local', name: 'Nha Trang biển đảo 4N3Đ',
      description: 'Tour 3 đảo, city tour Nha Trang, ẩm thực chay. Khách sạn 5★ địa phương.',
      days: [
        { title: 'Đón Cam Ranh – Nha Trang', areas: [A.KH], nights: 1, items: [
          item('Đón sân bay Cam Ranh', await route('TS-XE-03', 'Đón/tiễn sân bay Cam Ranh', 29)),
          item('Ăn tối chay', await menu('TS-NH-05', 'Set chay tối'), ['D']),
          item('Nghỉ đêm Coral Resort', await room('TS-KS-05', 'Deluxe hướng biển'), ['B'])] },
        { title: 'Tour 3 đảo', areas: [A.KH], nights: 1, items: [
          item('Tour 3 đảo (gồm tàu, ăn trưa)', await ticket('TS-CD-04', 'Tour 3 đảo – người lớn')),
          item('Ăn tối chay', await menu('TS-NH-05', 'Set chay tối'), ['D']),
          item('Nghỉ đêm Coral Resort', await room('TS-KS-05', 'Deluxe hướng biển'), ['B'])] },
        { title: 'City tour Nha Trang', areas: [A.KH], nights: 1, items: [
          item('Xe city tour Nha Trang', await route('TS-XE-03', 'City tour Nha Trang', 29)),
          item('Ăn trưa chay', await menu('TS-NH-05', 'Set chay trưa'), ['L']),
          item('Nghỉ đêm Coral Resort', await room('TS-KS-05', 'Deluxe hướng biển'), ['B'])] },
        { title: 'Tiễn Cam Ranh', areas: [A.KH], nights: 0, items: [
          item('Tiễn sân bay Cam Ranh', await route('TS-XE-03', 'Đón/tiễn sân bay Cam Ranh', 29))] },
      ] },
    { key: 'T04', yc: 'TS-YC-04', by: 'sale01@bbk.local', name: 'Đà Nẵng tiết kiệm 3N2Đ',
      description: 'Đà Nẵng – Hội An, khách sạn 4★ phòng Superior, xe 45 chỗ.',
      days: [
        { title: 'Đón sân bay – Đà Nẵng', areas: [A.DN], nights: 1, items: [
          item('Đón sân bay Đà Nẵng', await sb(45)),
          item('Ăn tối', await menu('TS-NH-01', 'Set B tối'), ['D']),
          item('Nghỉ đêm Biển Ngọc', await room('TS-KS-01', 'Superior'), ['B'])] },
        { title: 'Hội An', areas: [A.DN], nights: 1, items: [
          item('Xe Đà Nẵng – Hội An trọn ngày', await route('TS-XE-01', 'Đà Nẵng – Hội An trọn ngày', 45)),
          item('Ăn trưa', await menu('TS-NH-01', 'Set A trưa'), ['L']),
          item('Bảo tàng Gốm Cổ', await ticket('TS-CD-05', 'Vé người lớn')),
          item('Nghỉ đêm Biển Ngọc', await room('TS-KS-01', 'Superior'), ['B'])] },
        { title: 'Tiễn sân bay', areas: [A.DN], nights: 0, items: [item('Tiễn sân bay Đà Nẵng', await sb(45))] },
      ] },
    { key: 'T05', yc: 'TS-YC-05', by: 'sale02@bbk.local', name: 'Hà Nội – Hạ Long 4N3Đ (1 đêm Hạ Long)',
      description: 'Hà Nội 2 đêm, Hạ Long 1 đêm, du thuyền và show Ký Ức Phố Cổ.',
      days: [
        { title: 'Đón Nội Bài – Hà Nội', areas: [A.HN], nights: 1, items: [
          item('Đón sân bay Nội Bài', await nb(29)),
          item('Ăn tối món Hoa', await menu('TS-NH-03', 'Set Quảng Đông 8 món'), ['D']),
          item('Nghỉ đêm Hà Nội', await room('TS-KS-04', 'Superior'), ['B'])] },
        { title: 'Hà Nội – Hạ Long – du thuyền', areas: [A.HN, A.QN], nights: 1, items: [
          item('Xe Hà Nội – Hạ Long', await route('TS-XE-02', 'Hà Nội – Hạ Long một chiều', 29)),
          item('Du thuyền ngày', await ticket('TS-CD-02', 'Du thuyền ngày – người lớn')),
          item('Ăn tối buffet', await menu('TS-NH-04', 'Buffet tối cao cấp'), ['D']),
          item('Nghỉ đêm Hạ Long', await room('TS-KS-03', 'Phòng ROH (run of house)'), ['B'])] },
        { title: 'Hạ Long – Hà Nội – show', areas: [A.QN, A.HN], nights: 1, items: [
          item('Ăn trưa buffet', await menu('TS-NH-04', 'Buffet trưa hải sản'), ['L']),
          item('Xe Hạ Long – Hà Nội', await route('TS-XE-02', 'Hà Nội – Hạ Long một chiều', 29)),
          item('Show Ký Ức Phố Cổ', await ticket('TS-CD-03', 'Ghế tiêu chuẩn')),
          item('Nghỉ đêm Hà Nội', await room('TS-KS-04', 'Superior'), ['B'])] },
        { title: 'Tiễn Nội Bài', areas: [A.HN], nights: 0, items: [item('Tiễn sân bay Nội Bài', await nb(29))] },
      ] },
  ];
  const tours = {};
  for (const t of TOURS) {
    const created = await api(t.by, 'POST', '/tours', {
      name: t.name, description: t.description, durationDays: t.days.length,
      dayTitles: t.days.map((x) => x.title), tourRequestId: yc[t.yc],
    });
    const id = created.id ?? created.tour?.id;
    for (const [i, day] of t.days.entries())
      await api(t.by, 'PUT', `/tours/${id}/days/${i + 1}`, {
        title: day.title, description: null, administrativeAreaIds: day.areas, nights: day.nights, items: day.items,
      });
    await api(t.by, 'PATCH', `/tours/${id}/status`, { status: 'ACTIVE' });
    tours[t.key] = { id, by: t.by };
  }
  console.log(`  ${TOURS.length} tour`);

  // 4. Báo giá — số lượng theo gợi ý của app (price-preview), giá lấy đúng giá kho mà app chọn.
  const UNIT = { ACCOMMODATION: 'ROOM', DINING: 'PERSON', ATTRACTION: 'PERSON', TRANSPORT: 'PACKAGE' };
  async function quote(by, tourKey, { partner, seg: segCode, start, paying, foc, markup }) {
    const tourId = tours[tourKey].id;
    const detail = await api(by, 'GET', `/tours/${tourId}`);
    const cat = new Map(detail.days.flatMap((d) => d.items.map((i) => [i.id, i.serviceCategory])));
    const q = new URLSearchParams({ startDate: start, marketSegmentId: seg[segCode], payingGuestCount: paying, focGuestCount: foc });
    const preview = await api(by, 'GET', `/tours/${tourId}/price-preview?${q}`);
    const guests = paying + foc;
    const items = preview.map((p) => {
      const category = cat.get(p.tourItemId);
      const fallback = category === 'ACCOMMODATION' ? Math.ceil(guests / 2) : category === 'TRANSPORT' ? 1 : guests;
      return {
        tourItemId: p.tourItemId,
        quantity: p.suggestion?.quantity ?? fallback,
        unit: p.price?.pricingUnit ?? UNIT[category] ?? 'PERSON',
        servicePriceId: p.status === 'PRICED' ? p.price.id : null,
      };
    });
    const missing = preview.filter((p) => p.status !== 'PRICED');
    if (missing.length) console.log(`    ! ${tourKey} ${start}: ${missing.length} dòng chưa có giá (${[...new Set(missing.map((m) => m.status))]})`);
    const created = await api(by, 'POST', `/tours/${tourId}/quotations`, {
      partnerAgentId: ag[partner], marketSegmentId: seg[segCode], startDate: start, validUntil: '2027-02-28',
      payingGuestCount: paying, focGuestCount: foc, currencyCode: 'USD', exchangeRate: 26000, markupPercent: markup,
      singleRoomSupplement: null, isNoShopping: false, flightInfo: '', items,
    });
    return created.id ?? created.quotation?.id;
  }
  const S1 = 'sale01@bbk.local';
  const S2 = 'sale02@bbk.local';
  const TQ = 'tq-01@bbk.local';
  const done = [];

  // Q1 — nháp đơn giản.
  const q1 = await quote(S1, 'T01', { partner: 'TS-AG-01', seg: 'TW', start: '2027-03-10', paying: 20, foc: 1, markup: 15 });
  done.push(['Q1', q1, 'DRAFT']);

  // Q2 — nháp có 3 mức số khách + 2 phương án khách sạn (A Deluxe hướng biển / B Junior Suite).
  const q2 = await quote(S1, 'T01', { partner: 'TS-AG-01', seg: 'TW', start: '2027-03-17', paying: 20, foc: 1, markup: 15 });
  await api(S1, 'PUT', `/quotations/${q2}/pax-tiers`, {
    tiers: [{ minPayingGuests: 10, maxPayingGuests: 14 }, { minPayingGuests: 15, maxPayingGuests: 19 }, { minPayingGuests: 20, maxPayingGuests: 25 }],
  });
  {
    // App bắt buộc mọi dòng thuộc ít nhất một phương án: A = toàn bộ dòng hiện có (KS Deluxe hướng biển);
    // B = các dòng dùng chung + phòng Junior Suite thêm mới.
    const d = await api(S1, 'GET', `/quotations/${q2}`);
    const all = d.items ?? d.quotation?.items ?? [];
    const isHotel = (i) => i.serviceCategory === 'ACCOMMODATION';
    await api(S1, 'POST', `/quotations/${q2}/options`, {
      code: 'A', name: 'Khách sạn 4★ – Deluxe hướng biển', isSelected: true, itemIds: all.map((i) => i.id),
    });
    const optB = await api(S1, 'POST', `/quotations/${q2}/options`, {
      code: 'B', name: 'Khách sạn 4★ – Junior Suite', itemIds: all.filter((i) => !isHotel(i)).map((i) => i.id),
    });
    const optBId = optB.options.find((o) => o.code === 'B').id;
    const suite = await one(
      `SELECT sp.id FROM bbk_travel.service_price sp JOIN bbk_travel.room_type rt ON rt.id = sp.room_type_id
         JOIN bbk_travel.season se ON se.id = sp.season_id JOIN bbk_travel.market_segment ms ON ms.id = sp.market_segment_id
        WHERE rt.name = 'Junior Suite' AND se.code = 'TS-THAP-27' AND ms.code = 'TW' AND sp.is_active`,
      [], 'giá Junior Suite');
    for (const h of all.filter(isHotel))
      await api(S1, 'POST', `/quotations/${q2}/items`, {
        dayNumber: h.dayNumber ?? undefined, serviceCategory: 'ACCOMMODATION', servicePriceId: suite,
        name: `Junior Suite – ${h.name}`, quantity: h.quantity, unit: 'ROOM', occurrenceCount: h.occurrenceCount ?? 1,
        optionIds: [optBId],
      });
  }
  done.push(['Q2', q2, 'DRAFT + 2 phương án + 3 mức khách']);

  // Q3 — SALE-02 gửi Tổng quản duyệt (chờ duyệt).
  const q3 = await quote(S2, 'T05', { partner: 'TS-AG-04', seg: 'HKMO', start: '2027-03-22', paying: 18, foc: 1, markup: 18 });
  await api(S2, 'POST', `/quotations/${q3}/approval/submit`, {});
  done.push(['Q3', q3, 'chờ Tổng quản duyệt']);

  // Q4 — Tổng quản trả về.
  const q4 = await quote(S2, 'T05', { partner: 'TS-AG-04', seg: 'HKMO', start: '2027-04-05', paying: 18, foc: 1, markup: 18 });
  await api(S2, 'POST', `/quotations/${q4}/approval/submit`, {});
  await api(TQ, 'POST', `/quotations/${q4}/approval/reject`, {
    comment: 'Markup 18% cao so với giá đối thủ đang chào cho HK; xem lại markup và khách sạn Hạ Long rồi gửi lại.',
  });
  done.push(['Q4', q4, 'Tổng quản trả về']);

  // Q5 — Tổng quản đã duyệt, chờ SALE-02 gửi khách.
  const q5 = await quote(S2, 'T02', { partner: 'TS-AG-01', seg: 'TW', start: '2027-03-08', paying: 15, foc: 1, markup: 15 });
  await api(S2, 'POST', `/quotations/${q5}/approval/submit`, {});
  await api(TQ, 'POST', `/quotations/${q5}/approval/approve`, { comment: 'Đồng ý, gửi khách.' });
  done.push(['Q5', q5, 'đã duyệt, chưa gửi']);

  // Q6 — đã gửi khách.
  const q6 = await quote(S1, 'T02', { partner: 'TS-AG-01', seg: 'TW', start: '2027-04-12', paying: 15, foc: 1, markup: 15 });
  await api(S1, 'POST', `/quotations/${q6}/send`);
  done.push(['Q6', q6, 'SENT']);

  // Q7 — khách thương lượng, tạo phiên bản 2 giảm markup.
  const q7 = await quote(S1, 'T01', { partner: 'TS-AG-01', seg: 'TW', start: '2027-04-07', paying: 20, foc: 1, markup: 15 });
  await api(S1, 'POST', `/quotations/${q7}/send`);
  await api(S1, 'POST', `/quotations/${q7}/review`, { reason: 'Đối tác đề nghị giảm giá 3% vì đoàn đi lại lần 2.' });
  const v2 = await api(S1, 'POST', `/quotations/${q7}/versions`, { reason: 'Giảm markup 15% → 12% theo đề nghị của đối tác' });
  const q7v2 = v2.id ?? v2.quotation?.id;
  await api(S1, 'PATCH', `/quotations/${q7v2}`, { markupPercent: 12 });
  done.push(['Q7', q7, `UNDER_REVIEW → v2 ${q7v2}`]);

  // Q8 — chốt: gửi → khách xác nhận (app tự tạo đoàn) → dự toán.
  const q8 = await quote(S1, 'T03', { partner: 'TS-AG-02', seg: 'TW', start: '2026-12-15', paying: 30, foc: 2, markup: 14 });
  await api(S1, 'POST', `/quotations/${q8}/send`);
  await api(S1, 'POST', `/quotations/${q8}/confirm`);
  await api(S1, 'POST', `/quotations/${q8}/cost-estimates`, {});
  done.push(['Q8', q8, 'CONFIRMED + dự toán + đoàn']);

  // Q9 — huỷ.
  const q9 = await quote(S1, 'T04', { partner: 'TS-AG-03', seg: 'CN', start: '2027-03-25', paying: 25, foc: 1, markup: 12 });
  await api(S1, 'POST', `/quotations/${q9}/send`);
  await api(S1, 'POST', `/quotations/${q9}/cancel`, { reason: 'Khách chuyển sang công ty khác vì giá vé máy bay tăng.' });
  done.push(['Q9', q9, 'CANCELLED']);

  // Q10 — nháp có người cộng tác.
  const q10 = await quote(S1, 'T02', { partner: 'TS-AG-01', seg: 'TW', start: '2027-04-20', paying: 15, foc: 1, markup: 15 });
  await api(S1, 'PUT', `/quotations/${q10}/collaborators`, { userIds: [sale02] });
  done.push(['Q10', q10, 'DRAFT, SALE-02 cùng sửa']);

  for (const [k, id, s] of done) console.log(`  ${k.padEnd(4)} #${id}  ${s}`);
}

try {
  await main();
} finally {
  await db.end();
}
