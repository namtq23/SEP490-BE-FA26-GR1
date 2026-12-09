import { sql } from 'kysely';
import type { Executor } from '../../db/database.js';
import type { KnowledgeSourceType } from './knowledge.types.js';

export type IndexAction = 'UPSERT' | 'DELETE';

export interface IndexJob {
  id: number;
  sourceType: KnowledgeSourceType;
  sourceId: number;
  action: IndexAction;
  attempts: number;
}

/** Thử tối đa 5 lần rồi chuyển FAILED (spec BE-AIR §5.5). */
export const MAX_INDEX_ATTEMPTS = 5;

export const aiIndexJobRepository = {
  /**
   * Tạo việc nhúng — gọi trong CÙNG transaction với thao tác ghi nguồn. Mỗi nguồn tối đa một việc PENDING:
   * đã có thì chỉ cập nhật action (việc mới nhất quyết định).
   */
  async enqueue(
    db: Executor,
    sourceType: KnowledgeSourceType,
    sourceId: number,
    action: IndexAction = 'UPSERT',
  ) {
    await db
      .insertInto('aiIndexJob')
      .values({ sourceType, sourceId, action })
      .onConflict((oc) =>
        oc.columns(['sourceType', 'sourceId']).where('status', '=', 'PENDING').doUpdateSet({ action }),
      )
      .execute();
  },

  async enqueueMany(db: Executor, sourceType: KnowledgeSourceType, sourceIds: number[]) {
    let n = 0;
    for (const id of sourceIds) {
      await aiIndexJobRepository.enqueue(db, sourceType, id, 'UPSERT');
      n++;
    }
    return n;
  },

  /** Nhận tối đa `limit` việc PENDING (SKIP LOCKED: nhiều worker không lấy trùng) → RUNNING, attempts + 1. */
  async claim(db: Executor, limit: number): Promise<IndexJob[]> {
    const rows = await db
      .updateTable('aiIndexJob')
      .set({ status: 'RUNNING', attempts: sql`attempts + 1` })
      .where('id', 'in', (eb) =>
        eb
          .selectFrom('aiIndexJob')
          .select('id')
          .where('status', '=', 'PENDING')
          .where('sourceType', 'not in', ['FEEDBACK_OPINION', 'SERVICE_TAG'])
          .orderBy('id')
          .limit(limit)
          .forUpdate()
          .skipLocked(),
      )
      .returning(['id', 'sourceType', 'sourceId', 'action', 'attempts'])
      .execute();
    return (rows as IndexJob[]).sort((a, b) => a.id - b.id);
  },

  async markDone(db: Executor, id: number) {
    await db
      .updateTable('aiIndexJob')
      .set({ status: 'DONE', doneAt: sql`CURRENT_TIMESTAMP`, lastError: null })
      .where('id', '=', id)
      .execute();
  },

  /**
   * Lỗi: còn lượt thì trả về PENDING để lần sau thử lại; hết lượt (hoặc đã có việc PENDING mới cho cùng
   * nguồn — việc đó sẽ làm thay) thì FAILED.
   */
  async markFailed(db: Executor, id: number, error: string) {
    await db
      .updateTable('aiIndexJob as j')
      .set({
        lastError: error.slice(0, 2000),
        status: sql`CASE WHEN j.attempts >= ${MAX_INDEX_ATTEMPTS} OR EXISTS (
          SELECT 1 FROM bbk_travel.ai_index_job p
          WHERE p.source_type = j.source_type AND p.source_id = j.source_id AND p.status = 'PENDING' AND p.id <> j.id
        ) THEN 'FAILED' ELSE 'PENDING' END`,
        doneAt: sql`CASE WHEN j.attempts >= ${MAX_INDEX_ATTEMPTS} THEN CURRENT_TIMESTAMP END`,
      })
      .where('j.id', '=', id)
      .execute();
  },

  /** Việc RUNNING bị bỏ dở (API tắt giữa chừng) → PENDING lại, trừ khi nguồn đã có việc PENDING khác. */
  async requeueStale(db: Executor, olderThanMinutes = 10) {
    await db
      .updateTable('aiIndexJob as j')
      .set({ status: 'PENDING' })
      .where('j.status', '=', 'RUNNING')
      .where('j.createdAt', '<', sql<Date>`now() - make_interval(mins => ${olderThanMinutes})`)
      .where(({ not, exists, selectFrom }) =>
        not(
          exists(
            selectFrom('aiIndexJob as p')
              .select('p.id')
              .whereRef('p.sourceType', '=', 'j.sourceType')
              .whereRef('p.sourceId', '=', 'j.sourceId')
              .where('p.status', '=', 'PENDING'),
          ),
        ),
      )
      .execute();
  },
};

export type AiIndexJobRepository = typeof aiIndexJobRepository;
