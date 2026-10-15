import type { Transaction } from 'kysely';
import { pino } from 'pino';
import type { AppContext } from '../../src/app-context.js';
import { loadEnv } from '../../src/config/env.js';
import type { DB, Executor } from '../../src/db/database.js';
import type { TxRunner } from '../../src/db/transaction.js';

/** Executor giả: service chỉ chuyển nó cho repository giả nên không cần implement. */
export const fakeDb = {} as Executor;

/** TxRunner giả: ghi lại userId của từng transaction để test kiểm tra app.user_id. */
export function fakeTxRunner() {
  const actors: number[] = [];
  const runInTx: TxRunner = (userId, fn) => {
    actors.push(userId);
    return fn({} as Transaction<DB>);
  };
  return { runInTx, actors };
}

export const testEnv = () =>
  loadEnv({
    NODE_ENV: 'test',
    DATABASE_URL: 'postgres://user:pass@localhost:5999/none',
    JWT_SECRET: 'test-secret-test-secret-test-secret-123',
  });

/** AppContext không có DB thật — dùng cho test HTTP không chạm DB (docs, 401, 404). */
export function fakeAppContext(): AppContext {
  const env = testEnv();
  return {
    env,
    db: fakeDb as AppContext['db'],
    runInTx: fakeTxRunner().runInTx,
    logger: pino({ level: 'silent' }),
  };
}
