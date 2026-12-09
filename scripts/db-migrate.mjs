/* eslint-disable no-console -- script dòng lệnh, in tiến trình ra terminal */
// Chạy migration trong db/migrations bằng node-pg-migrate (BE-CORE-11).
//   node scripts/db-migrate.mjs up          → áp mọi migration chưa chạy
//   node scripts/db-migrate.mjs down        → lùi 1 migration
//   node scripts/db-migrate.mjs create <tên> → tạo db/migrations/NNNN_<tên>.sql
// DB đã dựng từ db/init/00_init.sql trước khi có migration: tự đánh dấu 0001_baseline là đã chạy (--fake).
import { readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { runner } from 'node-pg-migrate';
import pg from 'pg';
import { validateMigrationPrefix } from './migration-order.mjs';

const DIR = 'db/migrations';
const TABLE = 'pgmigrations';
const BASELINE = '0001_baseline';

function databaseUrl() {
  const url = process.env.DATABASE_URL;
  if (!url) {
    console.error('Thiếu DATABASE_URL (vd postgres://bbk:bbk_dev_password@localhost:5433/bbk_travel).');
    process.exit(1);
  }
  return url;
}

const run = (url, opts) =>
  runner({
    databaseUrl: url,
    dir: DIR,
    migrationsTable: TABLE,
    migrationsSchema: 'public',
    checkOrder: true,
    // Tên file đánh số 0001_… (không phải timestamp): bỏ cảnh báo vô hại, thứ tự vẫn theo tên file.
    log: (msg) => {
      if (!String(msg).startsWith("Can't determine timestamp")) console.log(msg);
    },
    ...opts,
  });

/** Schema bbk_travel đã có (dựng bằng 00_init.sql) nhưng chưa có bảng pgmigrations. */
async function needsBaselineFake(url) {
  const client = new pg.Client({ connectionString: url });
  await client.connect();
  try {
    const { rows } = await client.query(
      `SELECT to_regclass('bbk_travel.supplier') IS NOT NULL AS has_schema,
              to_regclass('public.${TABLE}') IS NOT NULL AS has_table`,
    );
    if (!rows[0].has_schema) return false;
    if (!rows[0].has_table) return true;
    const done = await client.query(`SELECT 1 FROM public.${TABLE} WHERE name = $1`, [BASELINE]);
    return done.rowCount === 0;
  } finally {
    await client.end();
  }
}

/**
 * Hai migration cùng số 0013 (xe và visa) đã được đánh số lại: visa thành 0014 và 0015.
 * DB đã chạy theo tên cũ thì đổi tên bản ghi trong pgmigrations để `up` không báo lệch thứ tự.
 * Chạy lại nhiều lần an toàn; thứ tự cặp đổi: tên sau trước, để không đè nhau.
 */
const RENAMED = [
  ['0030_internal_visa_rate_approval', '0034_internal_visa_rate_approval'],
  ['0031_internal_visa_rate_approval', '0034_internal_visa_rate_approval'],
  ['0029_group_operations', '0033_group_operations'],
  ['0030_group_operations', '0033_group_operations'],
  ['0032_group_visa_intake', '0035_group_visa_intake'],
  ['0014_visa_exemption_any_nationality', '0015_visa_exemption_any_nationality'],
  ['0013_visa_airport_tier_exemption', '0014_visa_airport_tier_exemption'],
  ['0023_multilingual_service_names', '0024_multilingual_service_names'],
  // E1-06: phụ thu phòng đơn trùng số 0045/0046 với migration trên main (dịch vụ, AI) → 0048/0049.
  ['0046_quotation_item_single_supplement_override', '0049_quotation_item_single_supplement_override'],
  ['0045_quotation_item_single_supplement', '0048_quotation_item_single_supplement'],
  // Trưởng BP Thị trường trùng số 0055 với 0055_tour_request_source_text_12000 trên main → 0056.
  ['0055_sales_dept_head', '0056_sales_dept_head'],
  // BE-AIT phase 2 dời theo phase 1 → 0060–0061 (tên sau đổi trước).
  ['0060_knowledge_tour_day', '0061_knowledge_tour_day'],
  ['0059_market_affinity', '0060_market_affinity'],
  // BE-AIT phase 1 trùng số 0056 với 0056_sales_dept_head trên main → 0057–0059.
  ['0058_itinerary_draft', '0059_itinerary_draft'],
  ['0057_service_tag', '0058_service_tag'],
  ['0056_feedback_opinion', '0057_feedback_opinion'],
];

/**
 * Migration bị đánh số trùng rồi đổi số, mà nội dung chạy lại an toàn (idempotent): xoá bản ghi tên cũ để
 * chạy lại đúng một lần dưới tên mới, thay vì đổi tên bản ghi (đổi tên sẽ vướng kiểm tra thứ tự khi DB
 * chưa chạy các migration nằm giữa).
 * - 0031_fix_confirm_quotation_overload trùng số với 0031_quotation_feedback → 0036 (chỉ DROP FUNCTION IF
 *   EXISTS và lấp fulfilment_stage còn trống).
 */
const RERUNNABLE_RENAMED = ['0031_fix_confirm_quotation_overload'];

async function forgetRerunnableMigrations(url) {
  const client = new pg.Client({ connectionString: url });
  await client.connect();
  try {
    const { rows } = await client.query(`SELECT to_regclass('public.${TABLE}') IS NOT NULL AS has_table`);
    if (!rows[0].has_table) return;
    for (const name of RERUNNABLE_RENAMED) {
      const res = await client.query(`DELETE FROM public.${TABLE} WHERE name = $1`, [name]);
      if (res.rowCount) console.log(`Bỏ bản ghi migration ${name}: sẽ chạy lại dưới số mới`);
    }
  } finally {
    await client.end();
  }
}

async function validateCompletedPrefix(url) {
  const client = new pg.Client({ connectionString: url });
  await client.connect();
  try {
    const exists = await client.query(`SELECT to_regclass('public.${TABLE}') IS NOT NULL AS present`);
    const completed = exists.rows[0].present
      ? (await client.query(`SELECT name FROM public.${TABLE}`)).rows.map((row) => row.name)
      : [];
    const files = readdirSync(DIR)
      .filter((file) => file.endsWith('.sql'))
      .map((file) => file.slice(0, -4))
      .sort();
    // These local branch migrations predate main's fulfilment/feedback migrations on some DBs.
    // Permit only this known branch to be ahead, while preserving its own dependency order.
    validateMigrationPrefix(files, completed, [
      [
        '0033_group_operations',
        '0034_internal_visa_rate_approval',
        '0035_group_visa_intake',
        // DB đã chạy phụ thu phòng đơn (E1-06) từ nhánh riêng trước 0045–0047 của main; không đụng chung đối tượng.
        '0048_quotation_item_single_supplement',
        '0049_quotation_item_single_supplement_override',
        // DB dev đã chạy Trưởng BP Thị trường từ nhánh riêng trước 0055 của main; không đụng chung đối tượng.
        '0056_sales_dept_head',
      ],
      // Nhóm riêng: DB đã chạy BE-AIT từ nhánh riêng trước 0056_sales_dept_head của main; không đụng chung đối tượng.
      [
        '0057_feedback_opinion',
        '0058_service_tag',
        '0059_itinerary_draft',
        '0060_market_affinity',
        '0061_knowledge_tour_day',
      ],
    ]);
  } finally {
    await client.end();
  }
}

async function renameLegacyMigrations(url) {
  const client = new pg.Client({ connectionString: url });
  await client.connect();
  try {
    const { rows } = await client.query(`SELECT to_regclass('public.${TABLE}') IS NOT NULL AS has_table`);
    if (!rows[0].has_table) return;
    for (const [from, to] of RENAMED) {
      const res = await client.query(
        `UPDATE public.${TABLE} SET name = $2
         WHERE name = $1 AND NOT EXISTS (SELECT 1 FROM public.${TABLE} WHERE name = $2)`,
        [from, to],
      );
      if (res.rowCount) console.log(`Đổi tên bản ghi migration ${from} → ${to}`);
    }
  } finally {
    await client.end();
  }
}

function create(name) {
  if (!name || !/^[a-z0-9_]+$/.test(name)) {
    console.error('Tên migration: chữ thường, số, gạch dưới (vd add_supplier_country).');
    process.exit(1);
  }
  const last = readdirSync(DIR)
    .map((f) => Number.parseInt(f, 10))
    .filter(Number.isFinite)
    .reduce((a, b) => Math.max(a, b), 0);
  const file = join(DIR, `${String(last + 1).padStart(4, '0')}_${name}.sql`);
  writeFileSync(file, '-- Up Migration\n\n\n-- Down Migration\n');
  console.log(`Đã tạo ${file}`);
}

const [action = 'up', arg] = process.argv.slice(2);

if (action === 'create') {
  create(arg);
} else if (action === 'up') {
  const url = databaseUrl();
  await renameLegacyMigrations(url);
  await forgetRerunnableMigrations(url);
  if (await needsBaselineFake(url)) {
    console.log(`Schema bbk_travel đã có sẵn → đánh dấu ${BASELINE} là đã chạy (không chạy lại).`);
    await run(url, { direction: 'up', count: 1, fake: true });
  }
  // Independent branch migrations may already have run in a different order.
  // Require a complete filename prefix before allowing the runner to apply its pending suffix.
  await validateCompletedPrefix(url);
  await run(url, { direction: 'up', checkOrder: false });
} else if (action === 'down') {
  await run(databaseUrl(), { direction: 'down', count: 1 });
} else {
  console.error(`Lệnh không hợp lệ: ${action} (up | down | create <tên>)`);
  process.exit(1);
}
