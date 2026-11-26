import { describe, expect, it, vi } from 'vitest';
import type { Kysely } from 'kysely';
import type { Logger } from 'pino';
import type { Env } from '../../config/env.js';
import type { DB } from '../../db/database.js';
import { aiIndexJobRepository } from './ai-index-job.repository.js';
import type { Indexer } from './indexer.js';
import { startAiWorker } from './worker.js';

vi.mock('./ai-index-job.repository.js', () => ({
  aiIndexJobRepository: { requeueStale: vi.fn(async () => {}) },
}));

function setup(purge: () => Promise<number>) {
  let day = '2026-11-26';
  const logger = { info: vi.fn(), error: vi.fn(), warn: vi.fn() };
  const indexer = { runBatch: vi.fn(async () => ({ claimed: 0, done: 0, failed: 0 })) };
  const purgeConversations = vi.fn(purge);
  const worker = startAiWorker({
    db: {} as Kysely<DB>,
    env: {} as Env,
    logger: logger as unknown as Logger,
    indexer: indexer as unknown as Indexer,
    purgeConversations,
    today: () => day,
  });
  return { worker, logger, indexer, purgeConversations, setDay: (d: string) => (day = d) };
}

describe('job ngày xoá hội thoại quá 180 ngày (BE-AQA-03)', () => {
  it('chạy ở lượt đầu mỗi ngày, các lượt sau trong ngày bỏ qua; vẫn chạy lô nhúng', async () => {
    const { worker, indexer, purgeConversations, logger, setDay } = setup(async () => 3);
    await worker.tick();
    await worker.tick();
    expect(purgeConversations).toHaveBeenCalledTimes(1);
    expect(logger.info).toHaveBeenCalledWith({ deleted: 3 }, expect.stringContaining('purged'));
    setDay('2026-11-27');
    await worker.tick();
    expect(purgeConversations).toHaveBeenCalledTimes(2);
    expect(indexer.runBatch).toHaveBeenCalledTimes(3);
    expect(aiIndexJobRepository.requeueStale).toHaveBeenCalled();
    worker.stop();
  });

  it('lỗi khi xoá: ghi log, không chặn lô nhúng, không thử lại trong cùng ngày', async () => {
    const { worker, indexer, purgeConversations, logger } = setup(async () => {
      throw new Error('db down');
    });
    await worker.tick();
    await worker.tick();
    expect(logger.error).toHaveBeenCalledWith(expect.anything(), 'AI conversation purge failed');
    expect(purgeConversations).toHaveBeenCalledTimes(1);
    expect(indexer.runBatch).toHaveBeenCalledTimes(2);
    worker.stop();
  });
});
