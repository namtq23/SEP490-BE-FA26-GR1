/* eslint-disable no-console -- script dòng lệnh */
// Sinh PDF hư cấu (hợp đồng, phụ lục, bảng giá) cho testset từ chính dữ liệu đã nạp trong DB, rồi chép ra 3 nơi:
//   A  db/testset/docs/<loại>/<mã NCC>/…          bản gốc — chọn file ở đây khi test luồng upload
//   B  <FE>/public/testset/<loại>/<mã NCC>/…      để link documentUrl trong DB mở được (http://localhost:5174/testset/…)
//   C  <do an>/Testset_Hoi_dong/…                 đánh số + 00_MUC_LUC.pdf, để mở cho hội đồng xem
// Dùng: DATABASE_URL=postgres://bbk:bbk_dev_password@localhost:5433/bbk_travel node db/testset/tools/make-docs.mjs
// In PDF bằng Chrome/Brave/Edge headless (đặt CHROME_PATH nếu không tự tìm thấy).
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

const STATUS_VI = {
  DRAFT: 'Nháp',
  PENDING: 'Chờ duyệt',
  APPROVED: 'Đã duyệt',
  RETURNED: 'Bị trả lại',
  EXPIRED: 'Hết hiệu lực',
};
const esc = (s) =>
  String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const d = (v) => (v ? new Date(v).toLocaleDateString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' }) : '');
const money = (v, cur) =>
  v == null ? '—' : cur === 'VND' ? `${Number(v).toLocaleString('vi-VN')} đ` : `${Number(v).toLocaleString('en-US')} ${cur}`;
const roundVnd = (x, cur) => (cur === 'VND' ? Math.round(x / 10000) * 10000 : Math.round(x));
const pathOf = (url) => url.slice(URL_PREFIX.length);

const CSS = `
@page { size: A4; margin: 18mm 16mm; }
body { font-family: 'Times New Roman', 'PingFang SC', serif; font-size: 12.5pt; color: #111; line-height: 1.45; }
.wm { position: fixed; top: 42%; left: -5%; width: 110%; text-align: center; transform: rotate(-28deg);
      font: 700 40pt Arial, sans-serif; color: rgba(200, 0, 0, .08); letter-spacing: 4px; }
.head { display: flex; justify-content: space-between; font-size: 11pt; border-bottom: 1.5px solid #111; padding-bottom: 6px; }
h1 { text-align: center; font-size: 17pt; margin: 18px 0 2px; text-transform: uppercase; }
.sub { text-align: center; margin: 0 0 14px; }
h2 { font-size: 12.5pt; margin: 14px 0 4px; }
table { width: 100%; border-collapse: collapse; margin: 6px 0; font-size: 11pt; }
th, td { border: 1px solid #555; padding: 4px 6px; vertical-align: top; }
th { background: #eee; } td.n { text-align: right; white-space: nowrap; }
.zh { color: #555; font-size: 10pt; }
.sign { display: flex; justify-content: space-around; margin-top: 30px; text-align: center; }
.sign div { width: 40%; } .sign i { display: block; height: 60px; }
.stamp { display: inline-block; border: 2px solid #b00; color: #b00; padding: 2px 10px; font-weight: 700; transform: rotate(-4deg); }
.note { font-size: 10.5pt; color: #333; } .foot { margin-top: 18px; font-size: 9.5pt; color: #666; border-top: 1px solid #ccc; padding-top: 4px; }
`;
const page = (title, body) => `<!doctype html><html lang="vi"><head><meta charset="utf-8"><title>${esc(title)}</title>
<style>${CSS}</style></head><body><div class="wm">DỮ LIỆU HƯ CẤU · CHỈ DÙNG KIỂM THỬ</div>${body}
<div class="foot">Tài liệu hư cấu thuộc bộ dữ liệu kiểm thử đồ án SEP490 – nhóm GR1. Không phải tài liệu thật của bất kỳ doanh nghiệp nào.</div>
</body></html>`;

const tmp = mkdtempSync(join(tmpdir(), 'testset-docs-'));
let printed = 0;
function printPdf(relPath, html) {
  const out = join(DOCS_A, relPath);
  mkdirSync(dirname(out), { recursive: true });
  const src = join(tmp, `${printed}.html`);
  writeFileSync(src, html);
  execFileSync(CHROME, ['--headless=new', '--disable-gpu', '--no-pdf-header-footer', `--print-to-pdf=${out}`, `file://${src}`], {
    stdio: 'ignore',
  });
  printed += 1;
}

const partyA = (s) => `
<p><b>BÊN A (Bên cung cấp):</b> ${esc(s.company)}<br>Mã số thuế: ${esc(s.taxCode)} · Địa chỉ: ${esc(s.address)}<br>
Đại diện liên hệ: ${esc(s.contactName)} – ${esc(s.contactPosition)} · ĐT: ${esc(s.contactPhone)} · Email: ${esc(s.contactEmail)}</p>
<p><b>BÊN B (Bên sử dụng dịch vụ):</b> BBK Travel – bộ phận Lưu trú.</p>`;

// ------------------------------------------------------------------ Lưu trú
async function accommodation(db) {
  const { rows: sups } = await db.query(`
    SELECT s.id, s.code, s.name AS company, s.tax_code AS "taxCode", s.address, s.status,
           h.id AS "hotelId", h.name AS hotel, h.name_en AS "hotelEn", h.name_zh AS "hotelZh", h.star_rating AS stars,
           h.equivalent_tier AS tier, a.name AS area,
           c.name AS "contactName", c.position AS "contactPosition", c.phone AS "contactPhone", c.email AS "contactEmail"
      FROM bbk_travel.supplier s JOIN bbk_travel.hotel h ON h.supplier_id = s.id
      LEFT JOIN bbk_travel.administrative_area a ON a.id = s.administrative_area_id
      LEFT JOIN bbk_travel.supplier_contact c ON c.supplier_id = s.id AND c.is_primary
     WHERE s.code LIKE 'TS-KS-%' ORDER BY s.code`);
  const out = [];
  for (const s of sups) {
    const { rows: rooms } = await db.query(
      `SELECT id, name, name_en, name_zh, max_occupancy, bed_type, is_roh, is_active FROM bbk_travel.room_type
        WHERE hotel_id = $1 ORDER BY id`,
      [s.hotelId],
    );
    const { rows: contracts } = await db.query(
      `SELECT c.*, k.name AS kind_name FROM bbk_travel.price_contract c
         LEFT JOIN bbk_travel.contract_kind k ON k.code = c.kind WHERE c.supplier_id = $1 ORDER BY c.id`,
      [s.id],
    );
    const entry = { ...s, rooms, contracts: [], sheets: [] };
    for (const c of contracts) {
      const { rows: adds } = await db.query(
        `SELECT a.*, k.name AS kind_name FROM bbk_travel.contract_addendum a
           LEFT JOIN bbk_travel.contract_kind k ON k.code = a.kind WHERE a.price_contract_id = $1 ORDER BY a.id`,
        [c.id],
      );
      entry.contracts.push({ ...c, addenda: adds });
      if (c.document_url) printPdf(pathOf(c.document_url), contractHtml(s, c, rooms));
      for (const a of adds) if (a.document_url) printPdf(pathOf(a.document_url), addendumHtml(s, c, a));
    }
    const { rows: sheets } = await db.query(
      `SELECT p.*, se.name AS season_name, se.start_date, se.end_date, a.addendum_number
         FROM bbk_travel.price_sheet p JOIN bbk_travel.season se ON se.id = p.season_id
         LEFT JOIN bbk_travel.contract_addendum a ON a.id = p.contract_addendum_id
        WHERE p.supplier_id = $1 ORDER BY se.start_date, p.version`,
      [s.id],
    );
    for (const p of sheets) {
      const { rows: cells } = await db.query(
        `SELECT c.*, ms.code AS seg FROM bbk_travel.price_sheet_cell c
           JOIN bbk_travel.market_segment ms ON ms.id = c.market_segment_id WHERE c.price_sheet_id = $1`,
        [p.id],
      );
      const contract = contracts.find((c) => c.id === p.price_contract_id);
      if (p.document_url) printPdf(pathOf(p.document_url), sheetHtml(s, contract, p, rooms, cells));
      entry.sheets.push(p);
    }
    out.push(entry);
  }
  return out;
}

function contractHtml(s, c, rooms) {
  const draft = c.negotiating ? '<p style="text-align:center"><span class="stamp">BẢN DỰ THẢO – ĐANG ĐÀM PHÁN</span></p>' : '';
  const principle = c.kind === 'PRINCIPLE';
  return page(c.contract_number, `
<div class="head"><span>${esc(s.company)}</span><span>Số: <b>${esc(c.contract_number)}</b></span></div>
<h1>Hợp đồng cung cấp dịch vụ lưu trú</h1><p class="sub">(${esc(c.kind_name)})</p>${draft}
${partyA(s)}
<h2>Điều 1. Đối tượng hợp đồng</h2>
<p>Bên A cung cấp dịch vụ phòng nghỉ tại <b>${esc(s.hotel)}</b> (${esc(s.hotelEn)} · <span class="zh">${esc(s.hotelZh)}</span>),
hạng ${s.stars} sao, địa chỉ ${esc(s.address)}, cho khách đoàn do Bên B gửi tới.</p>
<h2>Điều 2. Thời hạn hiệu lực</h2>
<p>Từ ngày <b>${d(c.valid_from)}</b> đến hết ngày <b>${d(c.valid_to)}</b>.</p>
<h2>Điều 3. Hạng phòng</h2>
<table><tr><th>Hạng phòng</th><th>Tên tiếng Anh / Trung</th><th>Sức chứa</th><th>Giường</th></tr>
${rooms
  .filter((r) => r.is_active)
  .map(
    (r) => `<tr><td>${esc(r.name)}${r.is_roh ? ' <i>(ROH – xếp phòng theo tình trạng)</i>' : ''}</td>
<td>${esc(r.name_en)} · <span class="zh">${esc(r.name_zh)}</span></td><td class="n">${r.max_occupancy} khách</td><td>${esc(r.bed_type)}</td></tr>`,
  )
  .join('')}</table>
<h2>Điều 4. Giá dịch vụ</h2>
<p>${
    principle
      ? 'Hợp đồng này là hợp đồng nguyên tắc. Giá phòng được chốt theo từng <b>phụ lục offer</b> cho từng khoảng thời gian, kèm bảng giá chi tiết.'
      : 'Giá phòng áp dụng theo <b>bảng giá từng mùa</b> do Bên A gửi và Bên B xác nhận. Bảng giá là phụ lục không tách rời của hợp đồng.'
  }
Giá tính theo phòng/đêm, đã gồm ăn sáng, phí phục vụ và VAT. Giá dành cho Bên B có thể khác nhau theo thị trường khách.</p>
<h2>Điều 5. Chính sách đoàn</h2>
<p>${esc(c.note ?? '')}. Phụ thu phòng đơn theo bảng giá. Trẻ em dưới 6 tuổi ngủ chung giường với bố mẹ được miễn phí.</p>
<h2>Điều 6. Huỷ và thay đổi</h2>
<p>Huỷ trước ngày đến từ 15 ngày: miễn phí. Từ 7 đến 14 ngày: thu 50% tiền phòng đêm đầu. Dưới 7 ngày hoặc không đến: thu 100% tiền phòng đêm đầu.</p>
<h2>Điều 7. Thanh toán</h2>
<p>Bên B chuyển khoản trong vòng 15 ngày kể từ ngày đoàn trả phòng, theo hoá đơn của Bên A.</p>
<div class="sign"><div><b>ĐẠI DIỆN BÊN A</b><i></i>${esc(s.contactName)}</div><div><b>ĐẠI DIỆN BÊN B</b><i></i>BBK Travel</div></div>`);
}

function addendumHtml(s, c, a) {
  return page(a.addendum_number, `
<div class="head"><span>${esc(s.company)}</span><span>Số: <b>${esc(a.addendum_number)}</b></span></div>
<h1>Phụ lục hợp đồng</h1><p class="sub">${esc(a.kind_name)} – lần ${a.version} · thuộc hợp đồng số ${esc(c.contract_number)}</p>
${partyA(s)}
<h2>Điều 1. Thời gian áp dụng</h2><p>Từ ngày <b>${d(a.valid_from)}</b> đến hết ngày <b>${d(a.valid_to)}</b>.</p>
<h2>Điều 2. Nội dung</h2><p>${esc(a.note ?? '')}. Giá chi tiết theo bảng giá kèm phụ lục này.</p>
<h2>Điều 3. Hiệu lực</h2><p>Các điều khoản khác giữ nguyên theo hợp đồng ${esc(c.contract_number)}. Phụ lục là phần không tách rời của hợp đồng.</p>
<div class="sign"><div><b>ĐẠI DIỆN BÊN A</b><i></i>${esc(s.contactName)}</div><div><b>ĐẠI DIỆN BÊN B</b><i></i>BBK Travel</div></div>`);
}

function sheetHtml(s, c, p, rooms, cells) {
  // Bảng bị trả lại vì "sai giá": PDF là bảng giá ĐÚNG của NCC (nhân viên nhập thấp hơn 5%) — để test đối chiếu.
  const wrong = p.status === 'RETURNED' && p.return_reason === 'wrong_price';
  const fix = (v) => (v == null ? null : wrong ? roundVnd(Number(v) / 0.95, p.currency_code) : v);
  const cur = p.currency_code;
  const rowsHtml = rooms
    .filter((r) => cells.some((x) => x.room_type_id === r.id))
    .map((r) => {
      const by = (seg) => cells.find((x) => x.room_type_id === r.id && x.seg === seg);
      const tw = by('TW');
      const offer = (seg) => {
        const x = by(seg);
        return x ? money(fix(x.offer_price), cur) : '—';
      };
      return `<tr><td>${esc(r.name)}<br><span class="zh">${esc(r.name_en)} · ${esc(r.name_zh)}</span></td>
<td class="n">${r.max_occupancy}</td><td class="n">${money(fix(tw?.common_price), cur)}</td>
<td class="n">${offer('TW')}</td><td class="n">${offer('CN')}</td><td class="n">${offer('HKMO')}</td>
<td class="n">${money(fix(tw?.single_supplement), cur)}</td>
<td class="n">${tw?.foc_paid_quantity ? `${tw.foc_paid_quantity}+${tw.foc_free_quantity}` : '—'}</td></tr>`;
    })
    .join('');
  return page(`Bảng giá ${s.code} ${p.season_name} v${p.version}`, `
<div class="head"><span>${esc(s.company)}</span><span>Ngày gửi: ${d(p.created_at)}</span></div>
<h1>Bảng giá phòng ${esc(p.season_name)}</h1>
<p class="sub"><b>${esc(s.hotel)}</b> · ${s.stars} sao · ${esc(s.area ?? '')}<br>
Áp dụng ${d(p.start_date)} – ${d(p.end_date)} · Phiên bản ${p.version} · Đơn vị tiền: ${cur}<br>
Theo hợp đồng ${esc(c.contract_number)}${p.addendum_number ? ` · phụ lục ${esc(p.addendum_number)}` : ''}</p>
<table><tr><th>Hạng phòng</th><th>Khách</th><th>Giá công bố</th><th>Giá BBK – Đài Loan</th><th>Giá BBK – Trung Quốc</th>
<th>Giá BBK – HK/Macao</th><th>Phụ thu phòng đơn</th><th>FOC</th></tr>${rowsHtml}</table>
<p class="note">Giá tính theo phòng/đêm, đã gồm ăn sáng, phí phục vụ và VAT. FOC "15+1": cứ 15 phòng trả tiền được miễn phí 1 phòng.
${p.version > 1 ? `<br>Bảng giá này thay thế phiên bản ${p.version - 1} kể từ ngày ký gửi.` : ''}</p>
<div class="sign"><div></div><div><b>XÁC NHẬN CỦA NCC</b><i></i>${esc(s.contactName)}</div></div>`);
}

// ------------------------------------------------------------------ Hội đồng: mục lục + bản đánh số
function councilIndex(groups) {
  const sections = groups
    .map(
      ({ title, items }) => `<h2>${esc(title)}</h2>
<table><tr><th>#</th><th>Mã</th><th>Cơ sở</th><th>Tỉnh/TP</th><th>Hạng</th><th>Hợp đồng</th><th>Bảng giá trong hệ thống</th></tr>
${items
  .map(
    (s, i) => `<tr><td>${i + 1}</td><td>${esc(s.code)}${s.status === 'INACTIVE' ? '<br><i>ngừng hợp tác</i>' : ''}</td>
<td>${esc(s.hotel)}</td><td>${esc(s.area ?? '')}</td><td>${s.stars}★ ${esc(s.tier)}</td>
<td>${s.contracts
      .map(
        (c) =>
          `${esc(c.contract_number)}<br><i>${esc(c.kind_name)}${c.negotiating ? ', đang đàm phán' : ''}</i>${c.addenda
            .map((a) => `<br>+ ${esc(a.addendum_number)}`)
            .join('')}`,
      )
      .join('<br>')}</td>
<td>${s.sheets.map((p) => `${esc(p.season_name)} v${p.version}: <b>${STATUS_VI[p.status]}</b>`).join('<br>')}</td></tr>`,
  )
  .join('')}</table>`,
    )
    .join('');
  return page('Mục lục bộ dữ liệu kiểm thử', `
<h1>Bộ dữ liệu kiểm thử – mục lục tài liệu</h1>
<p class="sub">Hệ thống quản lý giá dịch vụ và lập báo giá tour BBK Travel · SEP490 GR1</p>
<p class="note">Mỗi nhà cung cấp có một thư mục gồm hợp đồng (HD-…), phụ lục (PL-…) và các bảng giá NCC gửi (BG-…-&lt;mùa&gt;-v&lt;phiên bản&gt;).
Cột cuối là trạng thái của bảng giá tương ứng trong hệ thống: Nháp → Chờ duyệt → Đã duyệt / Bị trả lại; bản cũ chuyển Hết hiệu lực khi bản mới được duyệt.</p>
${sections}`);
}

const db = new pg.Client({ connectionString: process.env.DATABASE_URL });
await db.connect();
try {
  rmSync(join(DOCS_A, 'accommodation'), { recursive: true, force: true });
  const hotels = await accommodation(db);

  // B: bản copy để link mở được.
  rmSync(DOCS_B, { recursive: true, force: true });
  cpSync(DOCS_A, DOCS_B, { recursive: true });

  // C: thư mục cho hội đồng — đánh số theo bộ, mỗi NCC một thư mục.
  rmSync(DOCS_C, { recursive: true, force: true });
  hotels.forEach((s, i) => {
    const slug = s.hotel.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/gi, 'd').replace(/[^A-Za-z0-9]+/g, '-');
    cpSync(join(DOCS_A, 'accommodation', s.code), join(DOCS_C, '1_Luu_tru', `${String(i + 1).padStart(2, '0')}_${s.code}_${slug}`), {
      recursive: true,
    });
  });
  const indexHtml = join(tmp, 'index.html');
  writeFileSync(indexHtml, councilIndex([{ title: '1. Lưu trú', items: hotels }]));
  mkdirSync(DOCS_C, { recursive: true });
  execFileSync(CHROME, ['--headless=new', '--disable-gpu', '--no-pdf-header-footer', `--print-to-pdf=${join(DOCS_C, '00_MUC_LUC.pdf')}`, `file://${indexHtml}`], {
    stdio: 'ignore',
  });

  console.log(`Đã sinh ${printed} PDF\n  A ${DOCS_A}\n  B ${DOCS_B}\n  C ${DOCS_C}`);
} finally {
  await db.end();
  rmSync(tmp, { recursive: true, force: true });
}
