/* eslint-disable no-console -- script dòng lệnh */
// TESTSET 45 — Quy tắc giá (QT-…): quy tắc chung của BBK + quy tắc riêng NCC. Dữ liệu HƯ CẤU.
// Tạo QUA API THẬT: quy tắc chung do Tổng quản (TQ-01, không giới hạn loại dịch vụ), quy tắc riêng NCC do Quản lý
// đúng bộ phận (QL-LT / QL-NH / QL-XV). Chạy TRƯỚC bộ báo giá (50_) vì app áp quy tắc ngay khi tạo báo giá.
// Quy tắc chung gắn chữ "[testset]" ở ghi chú để file gỡ nhận ra; quy tắc riêng NCC bị gỡ cùng NCC TS-*.
// Gỡ: db/testset/sql/45_pricing_rules_down.sql.
import { api, db, idByCode, supplierId } from './_lib.mjs';

const MARK = '[testset]';
const TQ = 'tq-01@bbk.local';
const QL_LT = 'ql-lt@bbk.local';
const QL_NH = 'ql-nh@bbk.local';
const QL_XV = 'ql-xv@bbk.local';

const pct = (amount) => ({ mode: 'PERCENT', amount });
const vnd = (amount) => ({ mode: 'AMOUNT', amount, currency: 'VND' });
const inList = (attribute, values) => ({ attribute, operator: 'in', values: values.map(String) });
const gte = (attribute, value) => ({ attribute, operator: 'gte', value });
const lte = (attribute, value) => ({ attribute, operator: 'lte', value });

async function main() {
  await db.connect();
  const { rows } = await db.query(
    `SELECT count(*)::int AS n FROM bbk_travel.pricing_rule
      WHERE note LIKE $1 OR supplier_id IN (SELECT id FROM bbk_travel.supplier WHERE code LIKE 'TS-%')`,
    [`%${MARK}%`],
  );
  if (rows[0].n === 15) return console.log('  Quy tắc giá testset đã có — bỏ qua');
  if (rows[0].n > 0) throw new Error(`Quy tắc giá testset dở dang (${rows[0].n}/15) — chạy 45_pricing_rules_down.sql trước`);
  if ((await db.query("SELECT 1 FROM bbk_travel.supplier WHERE code = 'TS-XE-01'")).rowCount === 0)
    throw new Error('Chưa có bộ 1–3 — chạy node scripts/db-testset.mjs up');

  const star = { s4: await idByCode('star_tier', '4_STD'), i5: await idByCode('star_tier', '5_INTL'),
    l5: await idByCode('star_tier', '5_LOCAL'), n5: await idByCode('star_tier', '5_NEAR') };
  const seg = { TW: await idByCode('market_segment', 'TW'), CN: await idByCode('market_segment', 'CN'),
    HKMO: await idByCode('market_segment', 'HKMO') };
  const season = { cuoi26: await idByCode('season', 'TS-CUOI-26'), he27: await idByCode('season', 'TS-HE-27') };

  // ---------------------------------------------------------------- Quy tắc chung của BBK (Tổng quản)
  const general = [
    { name: 'Phụ thu cuối tuần KS 4–5★', kind: 'SURCHARGE', serviceCategories: ['ACCOMMODATION'], value: pct(10),
      conditions: [inList('weekday', [5, 6]), inList('star_tier', [star.s4, star.i5, star.l5, star.n5])],
      validFrom: '2027-01-01', validTo: '2027-12-31', note: 'Đêm thứ Sáu, thứ Bảy' },
    { name: 'Phụ thu Tết Nguyên đán', kind: 'SURCHARGE', serviceCategories: ['ACCOMMODATION', 'DINING', 'TRANSPORT'],
      value: pct(25), conditions: [inList('event', ['tet'])], validFrom: '2027-01-01', validTo: '2028-12-31',
      note: 'Theo lịch sự kiện Tết' },
    { name: 'Phụ thu Giáng sinh – Năm mới', kind: 'SURCHARGE', serviceCategories: ['ACCOMMODATION'], value: pct(15),
      conditions: [inList('event', ['noel'])], validFrom: '2026-12-01', validTo: '2027-12-31', note: null },
    { name: 'Ưu đãi đoàn đông từ 25 khách – ăn uống', kind: 'DISCOUNT', serviceCategories: ['DINING'], value: pct(-5),
      conditions: [gte('group_size', 25)], validFrom: '2026-10-01', validTo: '2027-12-31', note: null },
    { name: 'FOC vé tham quan 15+1', kind: 'FOC', serviceCategories: ['ATTRACTION'], focPolicy: { paid: 15, free: 1 },
      conditions: [gte('group_size', 16)], validFrom: '2026-10-01', validTo: '2027-12-31', note: 'Áp khi cảnh điểm không có FOC riêng' },
    { name: 'Markup thị trường Trung Quốc 10%', kind: 'MARKUP', serviceCategories: ['ACCOMMODATION', 'DINING', 'ATTRACTION', 'TRANSPORT'],
      value: pct(10), conditions: [inList('segment', [seg.CN])], validFrom: '2026-10-01', validTo: '2027-12-31',
      note: 'Thị trường cạnh tranh giá' },
    { name: 'Lưu trú tối thiểu 2 đêm KS 5★ cận chuẩn mùa hè', kind: 'MIN_STAY', serviceCategories: ['ACCOMMODATION'], minNights: 2,
      conditions: [inList('star_tier', [star.n5]), inList('season', [season.he27])], validFrom: '2027-05-01', validTo: '2027-08-31', note: null },
    { name: 'Phụ thu lễ hội pháo hoa Đà Nẵng (DIFF)', kind: 'SURCHARGE', serviceCategories: ['ACCOMMODATION'], value: pct(20),
      conditions: [inList('event', ['diff'])], validFrom: '2027-01-01', validTo: '2027-12-31', status: 'PAUSED',
      note: 'Tạm dừng — chờ BTC công bố lịch 2027' },
    { name: 'Khuyến mãi hè 2026', kind: 'DISCOUNT', serviceCategories: ['ACCOMMODATION'], value: pct(-8),
      conditions: [], validFrom: '2026-05-01', validTo: '2026-08-31', note: 'Đã hết hạn' },
  ];
  for (const r of general)
    await api(TQ, 'POST', '/rules', { ...r, note: [r.note, MARK].filter(Boolean).join(' ') });
  console.log(`  ${general.length} quy tắc chung`);

  // ---------------------------------------------------------------- Quy tắc riêng NCC (Quản lý đúng bộ phận)
  const exceptions = [
    [QL_LT, { supplierId: await supplierId('TS-KS-01'), name: 'Biển Ngọc giảm 10% đoàn từ 20 khách', kind: 'DISCOUNT',
      serviceCategories: ['ACCOMMODATION'], value: pct(-10), conditions: [gte('group_size', 20)],
      validFrom: '2027-01-01', validTo: '2027-12-31', documentRef: 'HĐ HD-TS-KS-01-2027, điều 5' }],
    [QL_LT, { supplierId: await supplierId('TS-KS-03'), name: 'Pearl Bay phụ thu tối thứ Bảy', kind: 'SURCHARGE',
      serviceCategories: ['ACCOMMODATION'], value: vnd(300000), conditions: [inList('weekday', [6])],
      validFrom: '2027-01-01', validTo: '2027-12-31', documentRef: 'PL-TS-KS-03-OFFER-01' }],
    [QL_LT, { supplierId: await supplierId('TS-KS-05'), name: 'Coral Resort ở tối thiểu 2 đêm cuối năm', kind: 'MIN_STAY',
      serviceCategories: ['ACCOMMODATION'], minNights: 2, conditions: [inList('season', [season.cuoi26])],
      validFrom: '2026-10-01', validTo: '2026-12-31', documentRef: 'HĐ HD-TS-KS-05-2627' }],
    [QL_NH, { supplierId: await supplierId('TS-NH-04'), name: 'Buffet Vịnh Ngọc FOC 10+1', kind: 'FOC',
      serviceCategories: ['DINING'], focPolicy: { paid: 10, free: 1 }, conditions: [],
      validFrom: '2027-01-01', validTo: '2027-12-31', documentRef: 'HĐ HD-TS-NH-04-2027' }],
    [QL_NH, { supplierId: await supplierId('TS-CD-01'), name: 'Đỉnh Mây giảm 5% đoàn từ 20 khách', kind: 'DISCOUNT',
      serviceCategories: ['ATTRACTION'], value: pct(-5), conditions: [gte('group_size', 20)],
      validFrom: '2027-01-01', validTo: '2027-12-31', documentRef: 'HĐ HD-TS-CD-01-2027' }],
    [QL_XV, { supplierId: await supplierId('TS-XE-01'), name: 'Sông Hàn phụ thu đặt gấp dưới 7 ngày', kind: 'SURCHARGE',
      serviceCategories: ['TRANSPORT'], value: vnd(200000), conditions: [lte('days_before', 7)],
      validFrom: '2027-01-01', validTo: '2027-12-31', documentRef: 'HĐ HD-TS-XE-01-2027' }],
  ];
  for (const [by, r] of exceptions) await api(by, 'POST', '/rule-exceptions', r);
  console.log(`  ${exceptions.length} quy tắc riêng NCC`);
}

try {
  await main();
} finally {
  await db.end();
}
