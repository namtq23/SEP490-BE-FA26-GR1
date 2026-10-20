import type { Express } from 'express';
import { pino } from 'pino';
import request from 'supertest';
import { createApp } from '../../src/app.js';
import { loadEnv } from '../../src/config/env.js';
import { createDatabase, type Database } from '../../src/db/database.js';
import { createTxRunner } from '../../src/db/transaction.js';

/** Mật khẩu dev trong db/seed/01_dev_users.sql. */
export const DEV_PASSWORD = 'Dev@123456';

export interface E2EContext {
  app: Express;
  database: Database;
}

/** App thật + DB thật (docker compose, DATABASE_URL trong .env). */
export function createE2EContext(): E2EContext {
  const env = loadEnv({ ...process.env, NODE_ENV: 'test', LOGIN_RATE_LIMIT_MAX: '1000' });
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
