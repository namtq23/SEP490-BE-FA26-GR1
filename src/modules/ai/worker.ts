import type { Kysely } from 'kysely';
import type { Logger } from 'pino';
import type { Env } from '../../config/env.js';
import type { DB } from '../../db/database.js';
import { aiIndexJobRepository } from './ai-index-job.repository.js';
import { createAiCore } from './ai-core.js';
import { knowledgeSources } from './knowledge-sources.js';
import { createIndexer, type Indexer } from './indexer.js';

/** Mỗi 10 s lấy tối đa 20 việc (spec BE-AIR §5.5). */
export const WORKER_INTERVAL_MS = 10_000;
export const WORKER_BATCH = 20;

/** Worker nhúng chạy trong tiến trình API. Một lượt chưa xong thì lượt sau bỏ qua. */
export function startAiWorker(deps: { db: Kysely<DB>; env: Env; logger: Logger; indexer?: Indexer }) {
  const indexer =
    deps.indexer ??
    createIndexer({
      db: deps.db,
      core: createAiCore({ db: deps.db, env: deps.env, logger: deps.logger }),
      sources: knowledgeSources,
    });
  let running = false;
  let stopped = false;

  const tick = async () => {
    if (running || stopped) return;
    running = true;
    try {
      const r = await indexer.runBatch(WORKER_BATCH);
      if (r.claimed) deps.logger.info(r, 'AI index batch');
    } catch (err) {
      deps.logger.error({ err }, 'AI index batch failed');
    } finally {
      running = false;
    }
  };

  void aiIndexJobRepository
    .requeueStale(deps.db)
    .catch((err: unknown) => deps.logger.error({ err }, 'AI requeue stale jobs failed'));
  const timer = setInterval(() => void tick(), WORKER_INTERVAL_MS);
  timer.unref();
  return {
    tick,
    stop() {
      stopped = true;
      clearInterval(timer);
    },
  };
}
