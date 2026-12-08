import type { Kysely } from 'kysely';
import type { Logger } from 'pino';
import type { Env } from '../../config/env.js';
import type { DB } from '../../db/database.js';
import { aiConversationRepository } from './ai-conversation.repository.js';
import { aiIndexJobRepository } from './ai-index-job.repository.js';
import { createAiCore } from './ai-core.js';
import { knowledgeSources } from './knowledge-sources.js';
import { createPageOcr } from './sources/page-ocr.js';
import { createSupplierSources } from './sources/supplier-sources.js';
import { createIndexer, type Indexer } from './indexer.js';
import { createAitWorker } from './ait/ait-worker.js';

/** Mỗi 10 s lấy tối đa 20 việc (spec BE-AIR §5.5). */
export const WORKER_INTERVAL_MS = 10_000;
export const WORKER_BATCH = 20;

/**
 * Worker nhúng chạy trong tiến trình API. Một lượt chưa xong thì lượt sau bỏ qua.
 * Kèm job ngày: xoá hội thoại hỏi đáp quá 180 ngày (BE-AQA-03) — chạy ở lượt đầu tiên của mỗi ngày.
 */
export function startAiWorker(deps: {
  db: Kysely<DB>;
  env: Env;
  logger: Logger;
  indexer?: Indexer;
  purgeConversations?: () => Promise<number>;
  today?: () => string;
}) {
  const core = createAiCore({ db: deps.db, env: deps.env, logger: deps.logger });
  const aitWorker = createAitWorker({
    db: deps.db,
    core,
    model: deps.env.AI_OPINION_MODEL ?? deps.env.OPENAI_CHAT_MODEL,
    warn: (data, message) => deps.logger.warn(data, message),
  });
  const indexer =
    deps.indexer ??
    createIndexer({
      db: deps.db,
      core,
      sources: {
        ...knowledgeSources,
        // Tài liệu NCC có OCR trang scan khi nhúng (BE-AQA-02); AI_PDF_OCR_MAX_PAGES = 0 thì tắt OCR.
        ...createSupplierSources(
          deps.env.AI_PDF_OCR_MAX_PAGES > 0
            ? {
                ocr: (ref) =>
                  createPageOcr({
                    core,
                    visionModel: deps.env.OPENAI_VISION_MODEL,
                    maxPages: deps.env.AI_PDF_OCR_MAX_PAGES,
                    logger: deps.logger,
                    ref,
                  }),
              }
            : {},
        ),
      },
    });
  const purgeConversations =
    deps.purgeConversations ?? (() => aiConversationRepository.purgeInactive(deps.db));
  const today = deps.today ?? (() => new Date().toISOString().slice(0, 10));
  let running = false;
  let stopped = false;
  let purgedDay: string | null = null;

  const purgeDaily = async () => {
    const day = today();
    if (purgedDay === day) return;
    purgedDay = day; // lỗi thì để ngày mai thử lại, không thử liên tục mỗi 10 s
    try {
      const deleted = await purgeConversations();
      if (deleted) deps.logger.info({ deleted }, 'AI conversations purged (> 180 ngày)');
    } catch (err) {
      deps.logger.error({ err }, 'AI conversation purge failed');
    }
  };

  const tick = async () => {
    if (running || stopped) return;
    running = true;
    try {
      await purgeDaily();
      if (deps.env.AI_ENABLED && deps.env.AIT_ENABLED) await aitWorker.runBatch();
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
