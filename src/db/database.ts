import pg from 'pg';
import { CamelCasePlugin, Kysely, PostgresDialect, type Transaction } from 'kysely';
import type { DB } from './generated/db.js';

export type { DB } from './generated/db.js';
export const DB_SCHEMA = 'bbk_travel';

// BIGINT (id, count) → number; NUMERIC → number; DATE → 'YYYY-MM-DD' (không lệch múi giờ).
pg.types.setTypeParser(pg.types.builtins.INT8, (v) => Number(v));
pg.types.setTypeParser(pg.types.builtins.NUMERIC, (v) => Number(v));
pg.types.setTypeParser(pg.types.builtins.DATE, (v) => v);

/** Kysely gốc hoặc transaction — repository nhận một trong hai. */
export type Executor = Kysely<DB> | Transaction<DB>;

export interface Database {
  db: Kysely<DB>;
  pool: pg.Pool;
  close: () => Promise<void>;
}

export function createDatabase(opts: { connectionString: string; max: number }): Database {
  const pool = new pg.Pool({
    connectionString: opts.connectionString,
    max: opts.max,
    options: `-c search_path=${DB_SCHEMA},public`,
  });
  const db = new Kysely<DB>({
    dialect: new PostgresDialect({ pool }),
    // snake_case trong DB ↔ camelCase trong TypeScript/JSON.
    plugins: [new CamelCasePlugin({ underscoreBeforeDigits: true })],
  });
  // db.destroy() cũng đóng pool.
  return { db, pool, close: () => db.destroy() };
}
