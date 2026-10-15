import type { Kysely } from 'kysely';
import type { Logger } from 'pino';
import type { Env } from './config/env.js';
import type { DB } from './db/database.js';
import type { TxRunner } from './db/transaction.js';

/** Phụ thuộc dùng chung, truyền tay (manual DI) vào từng module. */
export interface AppContext {
  env: Env;
  db: Kysely<DB>;
  runInTx: TxRunner;
  logger: Logger;
}
