import type { Kysely } from 'kysely';
import type { DB } from '../../db/database.js';
import type { AiCore } from './ai-core.js';
import { aiIndexJobRepository, type IndexJob } from './ai-index-job.repository.js';
import { chunkText, sha256 } from './chunker.js';
import { knowledgeRepository } from './knowledge.repository.js';
import type { KnowledgeSources, SourceDoc } from './knowledge.types.js';

interface PlannedChunk {
  title: string;
  content: string;
  contentHash: string;
  metadata: Record<string, unknown>;
}

/** Dựng các đoạn của tài liệu: mỗi phần chia riêng, metadata của phần (vd trang) đè metadata chung. */
export function planChunks(doc: SourceDoc): PlannedChunk[] {
  return doc.sections.flatMap((section) =>
    chunkText(section.text).map((content) => {
      const metadata = { ...doc.metadata, ...section.metadata };
      // Hash gồm cả tiêu đề: đổi tên tour thì vector cũng đổi.
      return { title: doc.title, content, contentHash: sha256(`${doc.title}\n${content}`), metadata };
    }),
  );
}

export interface IndexerDeps {
  db: Kysely<DB>;
  core: Pick<AiCore, 'embed'>;
  sources: KnowledgeSources;
  repo?: typeof knowledgeRepository;
  jobs?: typeof aiIndexJobRepository;
}

/**
 * Xử lý một việc nhúng (spec BE-AIR §5.5): dựng văn bản → chia đoạn → so content_hash →
 * chỉ nhúng đoạn mới/đã đổi (một lô) → upsert → xoá đoạn thừa. Nguồn không còn → xoá hết đoạn.
 */
export function createIndexer(deps: IndexerDeps) {
  const repo = deps.repo ?? knowledgeRepository;
  const jobs = deps.jobs ?? aiIndexJobRepository;

  async function indexSource(job: Pick<IndexJob, 'sourceType' | 'sourceId' | 'action'>) {
    const source = deps.sources[job.sourceType];
    if (!source) throw new Error(`Chưa có cách dựng tài liệu cho nguồn ${job.sourceType}`);
    const doc = job.action === 'DELETE' ? null : await source.build(deps.db, job.sourceId);
    if (!doc) {
      await repo.removeChunks(deps.db, job.sourceType, job.sourceId, 0);
      return { embedded: 0, kept: 0, deleted: true };
    }
    const planned = planChunks(doc);
    const existing = new Map(
      (await repo.existingHashes(deps.db, job.sourceType, job.sourceId)).map((r) => [
        r.chunkNo,
        r.contentHash,
      ]),
    );
    const changed = planned
      .map((c, i) => ({ ...c, chunkNo: i }))
      .filter((c) => existing.get(c.chunkNo) !== c.contentHash);
    const vectors = await deps.core.embed(
      changed.map((c) => c.content),
      { requestRef: `${job.sourceType}:${job.sourceId}` },
    );
    await deps.db.transaction().execute(async (trx) => {
      for (const [i, c] of changed.entries()) {
        await repo.upsertChunk(trx, {
          sourceType: job.sourceType,
          sourceId: job.sourceId,
          chunkNo: c.chunkNo,
          title: c.title,
          content: c.content,
          contentHash: c.contentHash,
          metadata: c.metadata,
          embedding: vectors[i]!,
        });
      }
      // Đoạn không đổi nội dung vẫn cập nhật metadata (vd số lần chốt, khu vực).
      for (const [i, c] of planned.entries()) {
        if (existing.get(i) === c.contentHash) {
          await repo.touchChunk(trx, { sourceType: job.sourceType, sourceId: job.sourceId, chunkNo: i }, c);
        }
      }
      await repo.removeChunks(trx, job.sourceType, job.sourceId, planned.length);
    });
    return { embedded: changed.length, kept: planned.length - changed.length, deleted: false };
  }

  /** Nhận và xử lý một lô việc; lỗi từng việc không chặn việc khác. */
  async function runBatch(limit = 20) {
    const claimed = await jobs.claim(deps.db, limit);
    let done = 0;
    let failed = 0;
    for (const job of claimed) {
      try {
        await indexSource(job);
        await jobs.markDone(deps.db, job.id);
        done++;
      } catch (err) {
        await jobs.markFailed(deps.db, job.id, err instanceof Error ? err.message : String(err));
        failed++;
      }
    }
    return { claimed: claimed.length, done, failed };
  }

  return { indexSource, runBatch };
}

export type Indexer = ReturnType<typeof createIndexer>;
