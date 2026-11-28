/* eslint-disable no-console -- script dòng lệnh */
// Sinh PDF hư cấu (hợp đồng, phụ lục, bảng giá) cho testset từ chính dữ liệu đã nạp trong DB, rồi chép ra 3 nơi:
//   A  db/testset/docs/<loại>/<mã NCC>/…          bản gốc — chọn file ở đây khi test luồng upload
//   B  <FE>/public/testset/<loại>/<mã NCC>/…      để link documentUrl trong DB mở được (http://localhost:5174/testset/…)
//   C  <do an>/Testset_Hoi_dong/…                 đánh số + 00_MUC_LUC.pdf, để mở cho hội đồng xem
// Dùng: node scripts/db-testset.mjs docs   (hoặc DATABASE_URL=… node db/testset/tools/make-docs.mjs)
// In PDF bằng Chrome/Brave/Edge headless (đặt CHROME_PATH nếu không tự tìm thấy).
// Bảng giá bị trả lại vì sai: PDF là bản ĐÚNG của NCC (để test đối chiếu), không phải số nhân viên nhập sai.
import { execFileSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import pg from 'pg';

const BE_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
const DOCS_A = join(BE_ROOT, 'db/testset/docs');
const DOCS_B = process.env.FE_PUBLIC_DIR ?? resolve(BE_ROOT, '../SEP490-FE-FA26-GR1/public/testset');
const DOCS_C = process.env.COUNCIL_DIR ?? resolve(BE_ROOT, '../../Testset_Hoi_dong');
const URL_PREFIX = 'http://localhost:5174/testset/';

const CHROME = [
  process.env.CHROME_PATH,
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/Applications/Brave Browser.app/Contents/MacOS/Brave Browser',
  '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
  '/Applications/Chromium.app/Contents/MacOS/Chromium',
  '/usr/bin/google-chrome',
  '/usr/bin/chromium',
].find((p) => p && existsSync(p));
if (!CHROME) throw new Error('Không tìm thấy Chrome/Brave/Edge — đặt CHROME_PATH');
if (!process.env.DATABASE_URL) throw new Error('Thiếu DATABASE_URL');

/** Bốn loại NCC: thư mục PDF, tiền tố mã, tên thư mục cho hội đồng, cách gọi trong hợp đồng. */
const CATS = [
  { key: 'accommodation', category: 'ACCOMMODATION', like: 'TS-KS-%', council: '1_Luu_tru', title: 'Lưu trú',
    contract: 'Hợp đồng cung cấp dịch vụ lưu trú', itemsTitle: 'Hạng phòng', sheetTitle: 'Bảng giá phòng' },
  { key: 'dining', category: 'DINING', like: 'TS-NH-%', council: '2_Nha_hang', title: 'Nhà hàng',
    contract: 'Hợp đồng cung cấp dịch vụ ăn uống', itemsTitle: 'Suất ăn', sheetTitle: 'Bảng giá suất ăn' },
  { key: 'attraction', category: 'ATTRACTION', like: 'TS-CD-%', council: '3_Canh_diem', title: 'Cảnh điểm',
    contract: 'Hợp đồng đại lý vé tham quan', itemsTitle: 'Loại vé', sheetTitle: 'Bảng giá vé' },
  { key: 'transport', category: 'TRANSPORT', like: 'TS-XE-%', council: '4_Xe', title: 'Xe',
    contract: 'Hợp đồng cung cấp dịch vụ vận chuyển', itemsTitle: 'Tuyến và loại xe', sheetTitle: 'Bảng giá xe' },
];

const STATUS_VI = { DRAFT: 'Nháp', PENDING: 'Chờ duyệt', APPROVED: 'Đã duyệt', RETURNED: 'Bị trả lại', EXPIRED: 'Hết hiệu lực' };
const MEAL_VI = { BREAKFAST: 'Sáng', LUNCH: 'Trưa', DINNER: 'Tối', SET: 'Set' };
const VISITOR_VI = { ADULT: 'Người lớn', CHILD: 'Trẻ em', SENIOR: 'Cao tuổi', INFANT: 'Em bé' };
const SEGMENTS = [
  ['TW', 'Đài Loan'],
  ['CN', 'Trung Quốc'],
  ['HKMO', 'HK/Macao'],
];

const esc = (s) =>
  String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const d = (v) => (v ? new Date(v).toLocaleDateString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' }) : '');
const money = (v, cur) =>
  v == null ? '—' : cur === 'VND' ? `${Number(v).toLocaleString('vi-VN')} đ` : `${Number(v).toLocaleString('en-US')} ${cur}`;
const step = (cat, cur) => (cur !== 'VND' ? 0.5 : cat === 'attraction' ? 1000 : 10000);
const roundTo = (x, s) => Math.round(x / s) * s;
const pathOf = (url) => url.slice(URL_PREFIX.length);
const slug = (s) =>
  s.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'D').replace(/[^A-Za-z0-9]+/g, '-').replace(/-$/, '');

const CSS = `
@page { size: A4; margin: 18mm 16mm; }
body { font-family: 'Times New Roman', 'PingFang SC', serif; font-size: 12.5pt; color: #111; line-height: 1.45; }
.wm { position: fixed; top: 42%; left: -5%; width: 110%; text-align: center; transform: rotate(-28deg);
      font: 700 40pt Arial, sans-serif; color: rgba(200, 0, 0, .08); letter-spacing: 4px; }
.head { display: flex; justify-content: space-between; font-size: 11pt; border-bottom: 1.5px solid #111; padding-bottom: 6px; }
h1 { text-align: center; font-size: 17pt; margin: 18px 0 2px; text-transform: uppercase; }
.sub { text-align: center; margin: 0 0 14px; }
h2 { font-size: 12.5pt; margin: 14px 0 4px; }
table { width: 100%; border-collapse: collapse; margin: 6px 0; font-size: 10.5pt; }
th, td { border: 1px solid #555; padding: 4px 6px; vertical-align: top; }
th { background: #eee; } td.n { text-align: right; white-space: nowrap; }
.zh { color: #555; font-size: 9.5pt; }
.sign { display: flex; justify-content: space-around; margin-top: 30px; text-align: center; }
.sign div { width: 40%; } .sign i { display: block; height: 60px; }
.stamp { display: inline-block; border: 2px solid #b00; color: #b00; padding: 2px 10px; font-weight: 700; transform: rotate(-4deg); }
.note { font-size: 10.5pt; color: #333; } .foot { margin-top: 18px; font-size: 9.5pt; color: #666; border-top: 1px solid #ccc; padding-top: 4px; }
`;
const page = (title, body) => `<!doctype html><html lang="vi"><head><meta charset="utf-8"><title>${esc(title)}</title>
<style>${CSS}</style></head><body><div class="wm">DỮ LIỆU HƯ CẤU · CHỈ DÙNG KIỂM THỬ</div>${body}
<div class="foot">Tài liệu hư cấu thuộc bộ dữ liệu kiểm thử đồ án SEP490 – nhóm GR1. Không phải tài liệu thật của bất kỳ doanh nghiệp nào.</div>
</body></html>`;
const signs = (s) =>
  `<div class="sign"><div><b>ĐẠI DIỆN BÊN A</b><i></i>${esc(s.contactName)}</div><div><b>ĐẠI DIỆN BÊN B</b><i></i>BBK Travel</div></div>`;
const partyA = (s) => `
<p><b>BÊN A (Bên cung cấp):</b> ${esc(s.company)}<br>Mã số thuế: ${esc(s.taxCode)} · Địa chỉ: ${esc(s.address)}<br>
Đại diện liên hệ: ${esc(s.contactName)} – ${esc(s.contactPosition)} · ĐT: ${esc(s.contactPhone)} · Email: ${esc(s.contactEmail)}</p>
<p><b>BÊN B (Bên sử dụng dịch vụ):</b> BBK Travel.</p>`;

const tmp = mkdtempSync(join(tmpdir(), 'testset-docs-'));
let printed = 0;
function printPdf(out, html) {
  mkdirSync(dirname(out), { recursive: true });
  const src = join(tmp, `${printed}.html`);
  writeFileSync(src, html);
  execFileSync(CHROME, ['--headless=new', '--disable-gpu', '--no-pdf-header-footer', `--print-to-pdf=${out}`, `file://${src}`], {
    stdio: 'ignore',
  });
  printed += 1;
}
const printDoc = (url, html) => printPdf(join(DOCS_A, pathOf(url)), html);

// ------------------------------------------------------------------ Đọc dữ liệu
async function loadSuppliers(db, cat) {
  const { rows } = await db.query(
    `SELECT s.id, s.code, s.name AS company, s.tax_code AS "taxCode", s.address, s.status, a.name AS area, vr.name AS region,
            COALESCE(h.name, r.name, at.name, s.name) AS facility,
            COALESCE(h.name_en, r.name_en, at.name_en, s.name_en) AS "facilityEn",
            COALESCE(h.name_zh, r.name_zh, at.name_zh, s.chinese_name) AS "facilityZh",
            h.star_rating AS stars, h.equivalent_tier AS tier, r.cuisine_type AS cuisine,
            c.name AS "contactName", c.position AS "contactPosition", c.phone AS "contactPhone", c.email AS "contactEmail"
       FROM bbk_travel.supplier s
       LEFT JOIN bbk_travel.administrative_area a ON a.id = s.administrative_area_id
       LEFT JOIN bbk_travel.vehicle_region vr ON vr.id = s.vehicle_region_id
       LEFT JOIN LATERAL (SELECT * FROM bbk_travel.hotel x WHERE x.supplier_id = s.id ORDER BY x.name, x.id LIMIT 1) h ON TRUE
       LEFT JOIN bbk_travel.restaurant r ON r.supplier_id = s.id
       LEFT JOIN bbk_travel.attraction at ON at.supplier_id = s.id
       LEFT JOIN bbk_travel.supplier_contact c ON c.supplier_id = s.id AND c.is_primary
      WHERE s.code LIKE $1 ORDER BY s.code`,
    [cat.like],
  );
  return rows;
}

/** Mục dịch vụ của NCC, chuẩn hoá về {id, name, en, zh, active, info} với info là các cột riêng của từng loại. */
async function loadItems(db, cat, s) {
  const q = {
    accommodation: `SELECT rt.id, rt.name, rt.name_en AS en, rt.name_zh AS zh, rt.is_active AS active,
        rt.max_occupancy || ' khách · ' || COALESCE(rt.bed_type, '') || CASE WHEN rt.is_roh THEN ' · ROH' ELSE '' END AS info
        FROM bbk_travel.room_type rt JOIN bbk_travel.hotel h ON h.id = rt.hotel_id WHERE h.supplier_id = $1 ORDER BY rt.id`,
    dining: `SELECT m.id, m.name, m.name_en AS en, m.name_zh AS zh, m.is_active AS active, m.meal_type AS meal,
        m.minimum_guests AS min, m.menu_content AS menu
        FROM bbk_travel.menu_package m JOIN bbk_travel.restaurant r ON r.id = m.restaurant_id WHERE r.supplier_id = $1 ORDER BY m.id`,
    attraction: `SELECT t.id, t.name, t.name_en AS en, t.name_zh AS zh, t.is_active AS active, t.visitor_category AS visitor,
        t.eligibility_conditions AS cond
        FROM bbk_travel.ticket_type t JOIN bbk_travel.attraction a ON a.id = t.attraction_id WHERE a.supplier_id = $1 ORDER BY t.id`,
    transport: `SELECT r.id, r.name, r.name_en AS en, r.name_zh AS zh, r.is_active AS active,
        r.origin || ' → ' || r.destination || ' · ' || r.distance_km::float || ' km · ' || r.standard_hours::float || ' giờ' AS info
        FROM bbk_travel.vehicle_route r WHERE r.supplier_id = $1 ORDER BY r.id`,
  }[cat.key];
  const { rows } = await db.query(q, [s.id]);
  return rows;
}

// ------------------------------------------------------------------ Hợp đồng, phụ lục
function itemTable(cat, items) {
  const active = items.filter((i) => i.active);
  const name = (i) => `${esc(i.name)}<br><span class="zh">${esc(i.en)} · ${esc(i.zh)}</span>`;
  if (cat.key === 'dining')
    return `<table><tr><th>Suất ăn</th><th>Bữa</th><th>Tối thiểu</th><th>Thực đơn</th></tr>${active
      .map((i) => `<tr><td>${name(i)}</td><td>${MEAL_VI[i.meal] ?? ''}</td><td class="n">${i.min ?? ''} khách</td><td>${esc(i.menu)}</td></tr>`)
      .join('')}</table>`;
  if (cat.key === 'attraction')
    return `<table><tr><th>Loại vé</th><th>Đối tượng</th><th>Điều kiện</th></tr>${active
      .map((i) => `<tr><td>${name(i)}</td><td>${VISITOR_VI[i.visitor] ?? esc(i.visitor)}</td><td>${esc(i.cond ?? '')}</td></tr>`)
      .join('')}</table>`;
  return `<table><tr><th>${cat.itemsTitle}</th><th>Thông tin</th></tr>${active
    .map((i) => `<tr><td>${name(i)}</td><td>${esc(i.info)}</td></tr>`)
    .join('')}</table>`;
}

const SUBJECT = {
  accommodation: (s) => `dịch vụ phòng nghỉ tại <b>${esc(s.facility)}</b> (hạng ${s.stars} sao), địa chỉ ${esc(s.address)}`,
  dining: (s) => `suất ăn cho khách đoàn tại <b>${esc(s.facility)}</b> (${esc(s.cuisine)}), địa chỉ ${esc(s.address)}`,
  attraction: (s) => `vé tham quan <b>${esc(s.facility)}</b> theo giá đại lý, địa chỉ ${esc(s.address)}`,
  transport: (s) => `xe du lịch có tài xế phục vụ khách đoàn${s.region ? ` khu vực ${esc(s.region)}` : ''}`,
};
const POLICY = {
  accommodation:
    'Phụ thu phòng đơn theo bảng giá. Trẻ em dưới 6 tuổi ngủ chung giường với bố mẹ được miễn phí. Huỷ trước 15 ngày: miễn phí; 7–14 ngày: thu 50% đêm đầu; dưới 7 ngày: thu 100% đêm đầu.',
  dining:
    'Bên B báo số khách và giờ ăn trước ít nhất 24 giờ. Giảm số khách quá 10% so với đặt trước thì thu 50% suất của phần giảm. Không áp dụng cho đồ uống gọi thêm.',
  attraction:
    'Vé đoàn từ 10 khách. Bên B gửi danh sách đoàn trước ngày tham quan 3 ngày. Vé đã xuất không hoàn, được đổi ngày một lần nếu báo trước 48 giờ.',
  transport:
    'Giá trọn chuyến theo tuyến và loại xe, đã gồm xăng dầu, cầu đường, lương lái xe. Vượt km tiêu chuẩn tính theo đơn giá km phát sinh; phụ thu ngoài giờ sau 21h. Huỷ trước 24 giờ không mất phí.',
};

function contractHtml(cat, s, c, items) {
  const draft = c.negotiating ? '<p style="text-align:center"><span class="stamp">BẢN DỰ THẢO – ĐANG ĐÀM PHÁN</span></p>' : '';
  const principle = c.kind === 'PRINCIPLE';
  return page(c.contract_number, `
<div class="head"><span>${esc(s.company)}</span><span>Số: <b>${esc(c.contract_number)}</b></span></div>
<h1>${cat.contract}</h1><p class="sub">(${esc(c.kind_name)})</p>${draft}
${partyA(s)}
<h2>Điều 1. Đối tượng hợp đồng</h2><p>Bên A cung cấp ${SUBJECT[cat.key](s)} cho khách đoàn do Bên B gửi tới.</p>
<h2>Điều 2. Thời hạn hiệu lực</h2><p>Từ ngày <b>${d(c.valid_from)}</b> đến hết ngày <b>${d(c.valid_to)}</b>.</p>
<h2>Điều 3. ${cat.itemsTitle}</h2>${itemTable(cat, items)}
<h2>Điều 4. Giá dịch vụ</h2><p>${
    principle
      ? 'Hợp đồng này là hợp đồng nguyên tắc. Giá được chốt theo từng <b>phụ lục offer</b> cho từng khoảng thời gian, kèm bảng giá chi tiết.'
      : 'Giá áp dụng theo <b>bảng giá từng mùa</b> do Bên A gửi và Bên B xác nhận. Bảng giá là phụ lục không tách rời của hợp đồng.'
  } Giá dành cho Bên B có thể khác nhau theo thị trường khách.</p>
<h2>Điều 5. Chính sách đoàn, huỷ và thay đổi</h2><p>${esc(c.note ?? '')}. ${POLICY[cat.key]}${c.terms ? ` ${esc(c.terms)}.` : ''}</p>
<h2>Điều 6. Thanh toán</h2><p>Bên B chuyển khoản trong vòng 15 ngày kể từ ngày sử dụng dịch vụ, theo hoá đơn của Bên A.</p>
${signs(s)}`);
}

function addendumHtml(s, c, a) {
  return page(a.addendum_number, `
<div class="head"><span>${esc(s.company)}</span><span>Số: <b>${esc(a.addendum_number)}</b></span></div>
<h1>Phụ lục hợp đồng</h1><p class="sub">${esc(a.kind_name)} – lần ${a.version} · thuộc hợp đồng số ${esc(c.contract_number)}</p>
${partyA(s)}
<h2>Điều 1. Thời gian áp dụng</h2><p>Từ ngày <b>${d(a.valid_from)}</b> đến hết ngày <b>${d(a.valid_to)}</b>.</p>
<h2>Điều 2. Nội dung</h2><p>${esc(a.note ?? '')}. Giá chi tiết theo bảng giá kèm phụ lục này.</p>
<h2>Điều 3. Hiệu lực</h2><p>Các điều khoản khác giữ nguyên theo hợp đồng ${esc(c.contract_number)}. Phụ lục là phần không tách rời của hợp đồng.</p>
${signs(s)}`);
}

// ------------------------------------------------------------------ Bảng giá
/** Giá trên PDF: bản đúng của NCC. Bảng bị trả lại vì sai giá/sai phân khúc được "sửa ngược" về đúng. */
function ncCells(cat, p, cells) {
  const st = step(cat.key, p.currency_code);
  return cells.map((x) => {
    if (p.status !== 'RETURNED') return x;
    if (p.return_reason === 'wrong_price')
      return {
        ...x,
        common_price: x.common_price && roundTo(x.common_price / 0.95, st),
        offer_price: x.offer_price && roundTo(x.offer_price / 0.95, st),
        single_supplement: x.single_supplement && roundTo(x.single_supplement / 0.95, st),
      };
    if (p.return_reason === 'wrong_segment' && x.seg === 'HKMO')
      return { ...x, offer_price: roundTo(x.common_price * 0.95, st) };
    return x;
  });
}

function sheetHtml(cat, s, c, p, items, rawCells) {
  const cur = p.currency_code;
  const cells = ncCells(cat, p, rawCells);
  const rows = items.filter((i) => cells.some((x) => x.item_id === i.id));
  const name = (i) => `${esc(i.name)}<br><span class="zh">${esc(i.en)} · ${esc(i.zh)}</span>`;
  const foc = (x) => (x?.foc_paid_quantity ? `${x.foc_paid_quantity}+${x.foc_free_quantity}` : '—');
  let table;
  if (cat.key === 'dining') {
    table = `<tr><th>Suất ăn</th><th>Bữa</th><th>Tối thiểu</th><th>Thực đơn</th><th>Giá công bố/khách</th><th>Giá BBK/khách</th><th>FOC</th></tr>${rows
      .map((i) => {
        const x = cells.find((y) => y.item_id === i.id);
        return `<tr><td>${name(i)}</td><td>${MEAL_VI[i.meal] ?? ''}</td><td class="n">${i.min ?? ''}</td><td>${esc(i.menu)}</td>
<td class="n">${money(x.common_price, cur)}</td><td class="n">${money(x.offer_price, cur)}</td><td class="n">${foc(x)}</td></tr>`;
      })
      .join('')}`;
  } else {
    const extraHead = { accommodation: '<th>Phụ thu phòng đơn</th><th>FOC</th>', attraction: '<th>FOC</th>', transport: '<th>Loại xe</th><th>Km phát sinh</th>' }[cat.key];
    table = `<tr><th>${cat.itemsTitle}</th><th>Thông tin</th><th>Giá công bố</th>${SEGMENTS.map(([, l]) => `<th>Giá BBK – ${l}</th>`).join('')}${extraHead}</tr>${rows
      .map((i) => {
        const by = (seg) => cells.find((x) => x.item_id === i.id && x.seg === seg);
        const tw = by('TW');
        const info = cat.key === 'attraction' ? `${VISITOR_VI[i.visitor] ?? ''}${i.cond ? `<br><span class="zh">${esc(i.cond)}</span>` : ''}` : esc(i.info);
        const extra = {
          accommodation: `<td class="n">${money(tw?.single_supplement, cur)}</td><td class="n">${foc(tw)}</td>`,
          attraction: `<td class="n">${foc(tw)}</td>`,
          transport: `<td>${esc(tw?.vehicle_type ?? '')}</td><td class="n">${money(tw?.extra_km_price, cur)}/km</td>`,
        }[cat.key];
        return `<tr><td>${name(i)}</td><td>${info}</td><td class="n">${money(tw?.common_price, cur)}</td>${SEGMENTS.map(
          ([code]) => `<td class="n">${money(by(code)?.offer_price, cur)}</td>`,
        ).join('')}${extra}</tr>`;
      })
      .join('')}`;
  }
  const unit = { accommodation: 'phòng/đêm, đã gồm ăn sáng, phí phục vụ và VAT', dining: 'khách, đã gồm trà đá và VAT', attraction: 'khách, đã gồm VAT', transport: 'chuyến, chưa gồm VAT' }[cat.key];
  return page(`${cat.sheetTitle} ${s.code} ${p.season_name} v${p.version}`, `
<div class="head"><span>${esc(s.company)}</span><span>Ngày gửi: ${d(p.created_at)}</span></div>
<h1>${cat.sheetTitle} ${esc(p.season_name)}</h1>
<p class="sub"><b>${esc(s.facility)}</b>${s.stars ? ` · ${s.stars} sao` : ''} · ${esc(s.area ?? '')}<br>
Áp dụng ${d(p.start_date)} – ${d(p.end_date)} · Phiên bản ${p.version} · Đơn vị tiền: ${cur}<br>
Theo hợp đồng ${esc(c.contract_number)}${p.addendum_number ? ` · phụ lục ${esc(p.addendum_number)}` : ''}</p>
<table>${table}</table>
<p class="note">Giá tính theo ${unit}.${cells.some((x) => x.foc_paid_quantity) ? ` FOC "15+1": cứ 15 ${cat.key === 'accommodation' ? 'phòng' : 'khách'} trả tiền được miễn phí 1.` : ''}
${p.version > 1 ? `<br>Bảng giá này thay thế phiên bản ${p.version - 1} kể từ ngày ký gửi.` : ''}</p>
<div class="sign"><div></div><div><b>XÁC NHẬN CỦA NCC</b><i></i>${esc(s.contactName)}</div></div>`);
}

/** Cảnh điểm bán vé theo giá công bố (giá trực tiếp, không HĐ): một PDF/năm. */
function publishedHtml(s, group, rows) {
  const title = group.season ? `Bảng giá vé đại lý ${group.season}` : `Bảng giá vé công bố năm ${group.year}`;
  return page(`${title} ${s.code}`, `
<div class="head"><span>${esc(s.company)}</span><span>${group.contract ? `Theo hợp đồng ${esc(group.contract)}` : `Năm ${group.year}`}</span></div>
<h1>${title}</h1><p class="sub"><b>${esc(s.facility)}</b> · ${esc(s.area ?? '')}<br>Áp dụng cho mọi thị trường · Đơn vị tiền: VND</p>
<table><tr><th>Loại vé</th><th>Đối tượng</th><th>Điều kiện</th><th>Giá/khách</th><th>Hiệu lực</th></tr>${rows
    .map(
      (r) => `<tr><td>${esc(r.name)}<br><span class="zh">${esc(r.en)} · ${esc(r.zh)}</span></td><td>${VISITOR_VI[r.visitor] ?? ''}</td>
<td>${esc(r.cond ?? '')}</td><td class="n">${money(r.unit_price, 'VND')}</td><td>${d(r.valid_from)} – ${d(r.valid_to)}</td></tr>`,
    )
    .join('')}</table>
<p class="note">Giá đã gồm VAT. Đoàn từ 20 khách liên hệ bộ phận bán vé đoàn.</p>`);
}

async function buildCategory(db, cat) {
  rmSync(join(DOCS_A, cat.key), { recursive: true, force: true });
  const suppliers = await loadSuppliers(db, cat);
  for (const s of suppliers) {
    const items = await loadItems(db, cat, s);
    const { rows: contracts } = await db.query(
      `SELECT c.*, k.name AS kind_name FROM bbk_travel.price_contract c
         LEFT JOIN bbk_travel.contract_kind k ON k.code = c.kind WHERE c.supplier_id = $1 ORDER BY c.id`,
      [s.id],
    );
    s.contracts = [];
    for (const c of contracts) {
      const { rows: adds } = await db.query(
        `SELECT a.*, k.name AS kind_name FROM bbk_travel.contract_addendum a
           LEFT JOIN bbk_travel.contract_kind k ON k.code = a.kind WHERE a.price_contract_id = $1 ORDER BY a.id`,
        [c.id],
      );
      // Điều kiện riêng NCC (vd Gala Giáng sinh – Năm mới) nằm trong điều kiện ô giá: in lại ở Điều 5 của HĐ.
      const { rows: notes } = await db.query(
        `SELECT DISTINCT x.note FROM bbk_travel.price_sheet_cell x
           JOIN bbk_travel.price_sheet p ON p.id = x.price_sheet_id WHERE p.price_contract_id = $1`,
        [c.id],
      );
      c.terms = notes.map((n) => n.note?.match(/Dịp Giáng sinh – Năm mới:.*/)?.[0]).find(Boolean);
      s.contracts.push({ ...c, addenda: adds });
      if (c.document_url) printDoc(c.document_url, contractHtml(cat, s, c, items));
      for (const a of adds) if (a.document_url) printDoc(a.document_url, addendumHtml(s, c, a));
    }
    const { rows: sheets } = await db.query(
      `SELECT p.*, se.name AS season_name, se.start_date, se.end_date, a.addendum_number
         FROM bbk_travel.price_sheet p JOIN bbk_travel.season se ON se.id = p.season_id
         LEFT JOIN bbk_travel.contract_addendum a ON a.id = p.contract_addendum_id
        WHERE p.supplier_id = $1 ORDER BY se.start_date, p.version`,
      [s.id],
    );
    s.sheets = sheets;
    for (const p of sheets) {
      const { rows: cells } = await db.query(
        `SELECT c.*, c.service_item_id AS item_id, ms.code AS seg, vt.name AS vehicle_type
           FROM bbk_travel.price_sheet_cell c
           LEFT JOIN bbk_travel.market_segment ms ON ms.id = c.market_segment_id
           LEFT JOIN bbk_travel.vehicle_type vt ON vt.id = c.vehicle_type_id
          WHERE c.price_sheet_id = $1`,
        [p.id],
      );
      for (const x of cells) for (const k of ['common_price', 'offer_price', 'single_supplement', 'extra_km_price']) x[k] = x[k] == null ? null : Number(x[k]);
      const contract = contracts.find((c) => c.id === p.price_contract_id);
      if (p.document_url) printDoc(p.document_url, sheetHtml(cat, s, contract, p, items, cells));
    }
    // Cảnh điểm: giá vé áp mọi thị trường nhập thẳng vào Kho giá → một PDF cho mỗi (HĐ, mùa), hoặc mỗi năm nếu không HĐ.
    s.published = [];
    if (cat.key === 'attraction') {
      const { rows } = await db.query(
        `SELECT t.name, t.name_en AS en, t.name_zh AS zh, t.visitor_category AS visitor, t.eligibility_conditions AS cond,
                sp.unit_price, sp.valid_from, sp.valid_to, extract(year FROM sp.valid_from)::int AS year,
                pc.contract_number AS contract, se.name AS season, se.code AS season_code
           FROM bbk_travel.service_price sp JOIN bbk_travel.ticket_type t ON t.id = sp.ticket_type_id
           JOIN bbk_travel.attraction a ON a.id = t.attraction_id
           LEFT JOIN bbk_travel.price_contract pc ON pc.id = sp.price_contract_id
           LEFT JOIN bbk_travel.season se ON se.id = sp.season_id
          WHERE a.supplier_id = $1 AND sp.market_segment_id IS NULL AND sp.is_active
          ORDER BY sp.valid_from, t.id`,
        [s.id],
      );
      const key = (r) => (r.season_code ? r.season_code.replace(/^TS-/, '').replace('-', '') : `CONGBO-${r.year}`);
      for (const k of [...new Set(rows.map(key))]) {
        const group = rows.filter((r) => key(r) === k);
        printPdf(join(DOCS_A, cat.key, s.code, `BG-${s.code}-${k}.pdf`), publishedHtml(s, group[0], group));
        s.published.push(group[0].season ?? `Giá công bố ${group[0].year}`);
      }
    }
  }
  return suppliers;
}

// ------------------------------------------------------------------ Hội đồng: mục lục + bản đánh số
function councilIndex(groups) {
  const info = (s) => (s.stars ? `${s.stars}★ ${esc(s.tier)}` : esc(s.cuisine ?? s.region ?? ''));
  const sections = groups
    .map(
      ({ cat, suppliers }, gi) => `<h2>${gi + 1}. ${cat.title}</h2>
<table><tr><th>#</th><th>Mã</th><th>Cơ sở</th><th>Tỉnh/TP</th><th>Thông tin</th><th>Hợp đồng</th><th>Bảng giá trong hệ thống</th></tr>
${suppliers
  .map(
    (s, i) => `<tr><td>${i + 1}</td><td>${esc(s.code)}${s.status === 'INACTIVE' ? '<br><i>ngừng hợp tác</i>' : ''}</td>
<td>${esc(s.facility)}</td><td>${esc(s.area ?? '')}</td><td>${info(s)}</td>
<td>${
      s.contracts
        .map(
          (c) =>
            `${esc(c.contract_number)}<br><i>${esc(c.kind_name)}${c.negotiating ? ', đang đàm phán' : ''}</i>${c.addenda
              .map((a) => `<br>+ ${esc(a.addendum_number)}`)
              .join('')}`,
        )
        .join('<br>') || '<i>Không có HĐ</i>'
    }</td>
<td>${[
      ...s.sheets.map((p) => `${esc(p.season_name)} v${p.version}: <b>${STATUS_VI[p.status]}</b>`),
      ...s.published.map((y) => `${esc(y)}: <b>giá trực tiếp</b>`),
    ].join('<br>')}</td></tr>`,
  )
  .join('')}</table>`,
    )
    .join('');
  return page('Mục lục bộ dữ liệu kiểm thử', `
<h1>Bộ dữ liệu kiểm thử – mục lục tài liệu</h1>
<p class="sub">Hệ thống quản lý giá dịch vụ và lập báo giá tour BBK Travel · SEP490 GR1</p>
<p class="note">Mỗi nhà cung cấp có một thư mục gồm hợp đồng (HD-…), phụ lục (PL-…) và các bảng giá NCC gửi (BG-…-&lt;mùa&gt;-v&lt;phiên bản&gt;).
Cột cuối là trạng thái của bảng giá tương ứng trong hệ thống: Nháp → Chờ duyệt → Đã duyệt / Bị trả lại; bản cũ chuyển Hết hiệu lực khi bản mới được duyệt.
"Giá trực tiếp": cảnh điểm bán theo giá công bố, nhập thẳng vào kho giá, không qua hợp đồng và duyệt.</p>
${sections}`);
}

const db = new pg.Client({ connectionString: process.env.DATABASE_URL });
await db.connect();
try {
  const groups = [];
  for (const cat of CATS) groups.push({ cat, suppliers: await buildCategory(db, cat) });

  // B: bản copy để link mở được.
  rmSync(DOCS_B, { recursive: true, force: true });
  cpSync(DOCS_A, DOCS_B, { recursive: true });

  // C: thư mục cho hội đồng — đánh số theo loại, mỗi NCC một thư mục.
  rmSync(DOCS_C, { recursive: true, force: true });
  for (const { cat, suppliers } of groups)
    suppliers.forEach((s, i) => {
      const src = join(DOCS_A, cat.key, s.code);
      if (existsSync(src))
        cpSync(src, join(DOCS_C, cat.council, `${String(i + 1).padStart(2, '0')}_${s.code}_${slug(s.facility)}`), { recursive: true });
    });
  printPdf(join(DOCS_C, '00_MUC_LUC.pdf'), councilIndex(groups));

  console.log(`Đã sinh ${printed} PDF\n  A ${DOCS_A}\n  B ${DOCS_B}\n  C ${DOCS_C}`);
} finally {
  await db.end();
  rmSync(tmp, { recursive: true, force: true });
}
