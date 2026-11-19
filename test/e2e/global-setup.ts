import { execFileSync } from 'node:child_process';
import pg from 'pg';
import { e2eDatabaseUrl } from './test-database.js';

/**
 * Chạy một lần trước bộ e2e: tạo DB `<tên>_test` nếu chưa có, áp migration, tài khoản dev và dữ liệu demo.
 * Migration và seed đều chạy lại an toàn, nên DB test luôn theo kịp schema mới.
 */
export default async function setup() {
  const url = new URL(e2eDatabaseUrl());
  const name = url.pathname.slice(1);
  const admin = new URL(url);
  admin.pathname = '/postgres';
  const client = new pg.Client({ connectionString: admin.toString() });
  await client.connect();
  try {
    const exists = await client.query('SELECT 1 FROM pg_database WHERE datname = $1', [name]);
    if (!exists.rowCount) await client.query(`CREATE DATABASE "${name.replace(/"/g, '""')}"`);
  } finally {
    await client.end();
  }
  const env = { ...process.env, DATABASE_URL: url.toString(), NODE_ENV: 'test' };
  execFileSync('node', ['scripts/db-migrate.mjs', 'up'], { env, stdio: 'inherit' });
  execFileSync('node', ['scripts/db-seed.mjs', 'dev'], { env, stdio: 'inherit' });
  // Dữ liệu demo (phân khúc, NCC mẫu…) như DB dev — một số e2e dùng phân khúc đang có. Lần 2 tự bỏ qua.
  execFileSync('node', ['scripts/db-seed.mjs', 'demo'], { env, stdio: 'inherit' });
}
