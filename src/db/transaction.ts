import { sql, type Kysely, type Transaction } from 'kysely';
import type { DB } from './database.js';

/**
 * Chạy fn trong một transaction và gắn người thao tác cho audit_log
 * (SELECT set_config('app.user_id', ..., true)). Trigger DEFERRED chạy lúc COMMIT,
 * lỗi nghiệp vụ (P0001) sẽ được ném ra từ đây và errorHandler chuyển thành 422.
 */
export type TxRunner = <T>(userId: number, fn: (trx: Transaction<DB>) => Promise<T>) => Promise<T>;

export function createTxRunner(db: Kysely<DB>): TxRunner {
  return (userId, fn) =>
    db.transaction().execute(async (trx) => {
      await sql`select set_config('app.user_id', ${String(userId)}, true)`.execute(trx);
      return fn(trx);
    });
}

/** Helper dùng trực tiếp (script, test) khi không cần inject. */
export function withTransaction<T>(
  db: Kysely<DB>,
  userId: number,
  fn: (trx: Transaction<DB>) => Promise<T>,
): Promise<T> {
  return createTxRunner(db)(userId, fn);
}
