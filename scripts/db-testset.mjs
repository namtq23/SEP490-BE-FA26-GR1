/* eslint-disable no-console -- script dòng lệnh, in tiến trình ra terminal */
// Bộ dữ liệu test chuẩn (db/testset) — CHỈ dùng trên DB local. Xem db/testset/README.md.
//   node scripts/db-testset.mjs snapshot          pg_dump DB (qua docker compose) → db/testset/.backups/<thời điểm>.dump
//   node scripts/db-testset.mjs restore <file>    pg_restore --clean từ file snapshot
//   node scripts/db-testset.mjs wipe              xoá toàn bộ dữ liệu nghiệp vụ (00_wipe.sql) — tự snapshot trước
//   node scripts/db-testset.mjs up                nạp các bộ theo thứ tự (10_, 20_, …); bộ đã có thì bỏ qua
//   node scripts/db-testset.mjs down              gỡ các bộ theo thứ tự ngược (…_down.sql)
//   node scripts/db-testset.mjs reset             down rồi up
//   node scripts/db-testset.mjs fresh             snapshot → wipe → up (về đúng bộ chuẩn, bỏ mọi dữ liệu khác)
//   node scripts/db-testset.mjs docs              sinh lại PDF (db/testset/tools/make-docs.mjs)
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import { createReadStream, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pipeline } from 'node:stream/promises';
import pg from 'pg';

const DIR = 'db/testset/sql';
const BACKUPS = 'db/testset/.backups';
const cmd = process.argv[2];

if (process.env.NODE_ENV === 'production') {
  console.error('Từ chối: testset chỉ dùng cho DB local (NODE_ENV=production).');
  process.exit(1);
}
const DATABASE_URL = process.env.DATABASE_URL ?? 'postgres://bbk:bbk_dev_password@localhost:5433/bbk_travel';
const dbUrl = new URL(DATABASE_URL);
const dbUser = decodeURIComponent(dbUrl.username);
const dbName = dbUrl.pathname.slice(1);

const files = readdirSync(DIR)
  .filter((f) => /^\d\d_.+\.sql$/.test(f))
  .sort();
const upFiles = files.filter((f) => !f.startsWith('00_') && !f.endsWith('_down.sql'));
const downFiles = files.filter((f) => f.endsWith('_down.sql')).reverse();

async function runSql(list) {
  const client = new pg.Client({ connectionString: DATABASE_URL });
  client.on('notice', (n) => console.log(`  ${n.message}`));
  await client.connect();
  try {
    for (const f of list) {
      console.log(`→ ${f}`);
      // Mỗi file tự BEGIN/COMMIT; lỗi giữa chừng → ROLLBACK, không để dữ liệu dở.
      await client.query(readFileSync(join(DIR, f), 'utf8')).catch(async (err) => {
        await client.query('ROLLBACK').catch(() => {});
        throw new Error(`${f}: ${err.message}`);
      });
    }
  } finally {
    await client.end();
  }
}

async function snapshot() {
  mkdirSync(BACKUPS, { recursive: true });
  const file = join(BACKUPS, `${new Date().toISOString().replace(/[:.]/g, '-')}.dump`);
  const p = spawnSync(
    'docker',
    ['compose', 'exec', '-T', 'db', 'pg_dump', '-U', dbUser, '-d', dbName, '-Fc'],
    {
      stdio: ['ignore', 'pipe', 'inherit'],
      maxBuffer: 1024 * 1024 * 1024,
    },
  );
  if (p.status !== 0)
    throw new Error('pg_dump thất bại (container db có đang chạy? `docker compose up -d db`)');
  writeFileSync(file, p.stdout);
  console.log(`Snapshot: ${file}`);
  return file;
}

async function restore(file) {
  if (!file) throw new Error('Dùng: node scripts/db-testset.mjs restore db/testset/.backups/<file>.dump');
  const p = spawn(
    'docker',
    [
      'compose',
      'exec',
      '-T',
      'db',
      'pg_restore',
      '-U',
      dbUser,
      '-d',
      dbName,
      '--clean',
      '--if-exists',
      '--no-owner',
      '--single-transaction',
    ],
    { stdio: ['pipe', 'inherit', 'inherit'] },
  );
  await pipeline(createReadStream(file), p.stdin);
  const code = await new Promise((r) => p.on('close', r));
  if (code !== 0) throw new Error(`pg_restore thoát với mã ${code}`);
  console.log(`Đã khôi phục từ ${file}`);
}

const docs = () =>
  execFileSync('node', ['db/testset/tools/make-docs.mjs'], {
    stdio: 'inherit',
    env: { ...process.env, DATABASE_URL },
  });

const actions = {
  snapshot,
  restore: () => restore(process.argv[3]),
  wipe: async () => {
    await snapshot();
    await runSql(['00_wipe.sql']);
  },
  up: () => runSql(upFiles),
  down: () => runSql(downFiles),
  reset: async () => {
    await runSql(downFiles);
    await runSql(upFiles);
  },
  fresh: async () => {
    await snapshot();
    await runSql(['00_wipe.sql', ...upFiles]);
  },
  docs,
};

if (!actions[cmd]) {
  console.error(
    'Dùng: node scripts/db-testset.mjs snapshot | restore <file> | wipe | up | down | reset | fresh | docs',
  );
  process.exit(1);
}
await actions[cmd]();
