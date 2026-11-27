import type { Express } from 'express';
import { pino } from 'pino';
import request from 'supertest';
import { createApp } from '../../src/app.js';
import { loadEnv } from '../../src/config/env.js';
import { createDatabase, type Database } from '../../src/db/database.js';
import { createTxRunner } from '../../src/db/transaction.js';
import { e2eDatabaseUrl } from './test-database.js';

/** Mật khẩu dev trong db/seed/01_dev_users.sql. */
export const DEV_PASSWORD = 'Dev@123456';

export interface E2EContext {
  app: Express;
  database: Database;
}

/** App thật + DB thật (docker compose, DATABASE_URL trong .env). */
export function createE2EContext(): E2EContext {
  const env = loadEnv({
    ...process.env,
    NODE_ENV: 'test',
    DATABASE_URL: e2eDatabaseUrl(),
    LOGIN_RATE_LIMIT_MAX: '1000',
  });
  const database = createDatabase({ connectionString: env.DATABASE_URL, max: 5 });
  const app = createApp({
    env,
    db: database.db,
    runInTx: createTxRunner(database.db),
    logger: pino({ level: 'silent' }),
  });
  return { app, database };
}

export async function login(app: Express, loginId: string, password = DEV_PASSWORD): Promise<string> {
  const res = await request(app).post('/api/v1/auth/login').send({ login: loginId, password });
  if (res.status !== 200)
    throw new Error(`Login ${loginId} failed: ${res.status} ${JSON.stringify(res.body)}`);
  return res.body.accessToken as string;
}

/** 'YYYY-MM-DD' của hôm nay + n ngày (giờ địa phương, khớp TZ của DB). */
export function addDays(n: number): string {
  const d = new Date();
  d.setDate(d.getDate() + n);
  const pad = (x: number) => String(x).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export const uniqueSuffix = () =>
  `${Date.now().toString(36)}${Math.floor(Math.random() * 1e4)}`.toUpperCase();

/**
 * Quản trị bớt một quyền của tài khoản trong lúc chạy test (override REVOKE, như màn "Vai trò & quyền").
 * Trả về hàm khôi phục đúng các override cũ — gọi ở afterAll.
 */
export async function revokePermission(
  app: Express,
  loginId: string,
  code: string,
): Promise<() => Promise<void>> {
  const admin = { authorization: `Bearer ${await login(app, 'admin@bbk.local')}` };
  const me = await request(app)
    .get('/api/v1/auth/me')
    .set('authorization', `Bearer ${await login(app, loginId)}`)
    .expect(200);
  const url = `/api/v1/users/${me.body.id}/permissions`;
  const perms = await request(app).get(url).set(admin).expect(200);
  const before = (perms.body.overrides as { code: string; effect: string }[]).map(({ code, effect }) => ({
    code,
    effect,
  }));
  const putRes = await request(app)
    .put(url)
    .set(admin)
    .send({ overrides: [...before.filter((o) => o.code !== code), { code, effect: 'REVOKE' }] });
  if (putRes.status !== 200) {
    throw new Error(`revokePermission(${loginId}, ${code}) failed: ${putRes.status} ${JSON.stringify(putRes.body)}`);
  }
  return async () => {
    await request(app).put(url).set(admin).send({ overrides: before }).expect(200);
  };
}
