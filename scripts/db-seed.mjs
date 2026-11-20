/* eslint-disable no-console -- script dòng lệnh, in tiến trình ra terminal */
// Nạp dữ liệu mẫu (BE-CORE-13). Chạy lại an toàn (ON CONFLICT DO NOTHING).
//   node scripts/db-seed.mjs dev   → tài khoản dev (db/seed/*.sql) — từ chối khi NODE_ENV=production
//   node scripts/db-seed.mjs demo  → dữ liệu minh hoạ (db/demo/02_seed_demo.sql)
//   node scripts/db-seed.mjs quotation → dữ liệu demo báo giá (db/demo/07_seed_quotation.sql)
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import pg from 'pg';

const SETS = {
  dev: () =>
    readdirSync('db/seed')
      .filter((f) => f.endsWith('.sql'))
      .sort()
      .map((f) => join('db/seed', f)),
  demo: () => ['db/demo/02_seed_demo.sql'],
  quotation: () => ['db/demo/07_seed_quotation.sql'],
};

const kind = process.argv[2];
if (!SETS[kind]) {
  console.error('Dùng: node scripts/db-seed.mjs dev | demo | quotation');
  process.exit(1);
}
if (kind === 'dev' && process.env.NODE_ENV === 'production') {
  console.error('Không nạp tài khoản dev khi NODE_ENV=production (mật khẩu dùng chung).');
  process.exit(1);
}
if (!process.env.DATABASE_URL) {
  console.error('Thiếu DATABASE_URL.');
  process.exit(1);
}

const client = new pg.Client({ connectionString: process.env.DATABASE_URL });
await client.connect();
try {
  for (const file of SETS[kind]()) {
    // File tự BEGIN/COMMIT; lỗi giữa chừng → ROLLBACK, không để dữ liệu dở.
    await client.query(readFileSync(file, 'utf8')).catch(async (err) => {
      await client.query('ROLLBACK').catch(() => {});
      throw new Error(`${file}: ${err.message}`);
    });
    console.log(`Đã nạp ${file}`);
  }
} finally {
  await client.end();
}
