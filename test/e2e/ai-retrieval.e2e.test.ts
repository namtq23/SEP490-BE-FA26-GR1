import { afterAll, describe, expect, it } from 'vitest';
import { createAiCore } from '../../src/modules/ai/ai-core.js';
import { aiIndexJobRepository } from '../../src/modules/ai/ai-index-job.repository.js';
import { createIndexer } from '../../src/modules/ai/indexer.js';
import { knowledgeSources } from '../../src/modules/ai/knowledge-sources.js';
import { createKnowledgeService } from '../../src/modules/ai/knowledge.service.js';
import type { SourceDoc } from '../../src/modules/ai/knowledge.types.js';
import { createFakeAiClient } from '../helpers/fake-ai-client.js';
import { createE2EContext } from './setup.js';

/** BE-AIR-02: worker nhúng (SKIP LOCKED, chỉ nhúng đoạn đổi) + tìm lai vector/full-text trên DB thật. */
describe('ai retrieval (DB)', () => {
  const { database } = createE2EContext();
  const db = database.db;
  // id nguồn lớn, không trùng dữ liệu thật (bảng knowledge_chunk không có khoá ngoại tới nguồn).
  const base = 900_000_000 + Math.floor(Math.random() * 1_000_000);
  const ids = [base, base + 1, base + 2];
  const docs = new Map<number, SourceDoc | null>([
    [
      ids[0]!,
      {
        title: 'Hà Nội – Hạ Long',
        metadata: { areaIds: [1, 17] },
        sections: [{ text: 'Ngày 1 Hà Nội. Ngày 2 du thuyền vịnh Hạ Long ngủ đêm.' }],
      },
    ],
    [
      ids[1]!,
      {
        title: 'Đà Nẵng – Hội An',
        metadata: { areaIds: [48] },
        sections: [{ text: 'Ngày 1 Đà Nẵng bãi biển. Ngày 2 phố cổ Hội An.' }],
      },
    ],
    [
      ids[2]!,
      {
        title: 'Ninh Bình',
        metadata: { areaIds: [37] },
        sections: [{ text: 'Tràng An, Bái Đính, mã tour NB-0042.' }],
      },
    ],
  ]);
  const fake = createFakeAiClient();
  const env = {
    AI_ENABLED: true,
    OPENAI_API_KEY: 'k',
    OPENAI_CHAT_MODEL: 'fake-chat',
    OPENAI_EMBEDDING_MODEL: 'fake-embed',
    AI_DAILY_TOKEN_BUDGET: 1_000_000_000,
  };
  const core = createAiCore({ db, env, client: fake.client });
  const indexer = createIndexer({
    db,
    core,
    // Nguồn giả cho id của test; việc của nguồn khác (test khác để lại) dùng cách dựng thật.
    sources: {
      ...knowledgeSources,
      TOUR_TEMPLATE: {
        build: async (db, id) =>
          docs.has(id) ? docs.get(id)! : knowledgeSources.TOUR_TEMPLATE!.build(db, id),
        listIds: async () => ids,
      },
    },
  });

  afterAll(async () => {
    await db
      .deleteFrom('knowledgeChunk')
      .where('sourceType', '=', 'TOUR_TEMPLATE')
      .where('sourceId', 'in', ids)
      .execute();
    await db
      .deleteFrom('aiIndexJob')
      .where('sourceType', '=', 'TOUR_TEMPLATE')
      .where('sourceId', 'in', ids)
      .execute();
    await db.deleteFrom('aiCallLog').where('requestRef', 'like', 'TOUR_TEMPLATE:9%').execute();
    await database.close();
  });

  const runAll = async () => {
    let total = { claimed: 0, done: 0, failed: 0 };
    for (;;) {
      const r = await indexer.runBatch(20);
      if (!r.claimed) return total;
      total = {
        claimed: total.claimed + r.claimed,
        done: total.done + r.done,
        failed: total.failed + r.failed,
      };
    }
  };

  it('keeps one pending job per source and indexes all of them', async () => {
    for (const id of ids) await aiIndexJobRepository.enqueue(db, 'TOUR_TEMPLATE', id);
    await aiIndexJobRepository.enqueue(db, 'TOUR_TEMPLATE', ids[0]!);
    const pending = await db
      .selectFrom('aiIndexJob')
      .select('id')
      .where('sourceId', 'in', ids)
      .where('status', '=', 'PENDING')
      .execute();
    expect(pending).toHaveLength(3);
    const r = await runAll();
    expect(r.done).toBeGreaterThanOrEqual(3);
    const own = await db
      .selectFrom('aiIndexJob')
      .select('status')
      .where('sourceType', '=', 'TOUR_TEMPLATE')
      .where('sourceId', 'in', ids)
      .execute();
    expect(own.map((j) => j.status)).toEqual(['DONE', 'DONE', 'DONE']);
    const chunks = await db
      .selectFrom('knowledgeChunk')
      .select('sourceId')
      .where('sourceId', 'in', ids)
      .execute();
    expect(chunks).toHaveLength(3);
  });

  it('re-embeds nothing when content is unchanged', async () => {
    const before = fake.embedCalls.flat().length;
    await indexer.indexSource({ sourceType: 'TOUR_TEMPLATE', sourceId: ids[0]!, action: 'UPSERT' });
    expect(fake.embedCalls.flat().length).toBe(before);
  });

  it('ranks by meaning and by keyword, filtered by source ids', async () => {
    const knowledge = createKnowledgeService({ db, core });
    const hits = await knowledge.search({
      query: 'du thuyền Hạ Long',
      sourceTypes: ['TOUR_TEMPLATE'],
      sourceIds: ids,
      k: 3,
    });
    expect(hits[0]?.sourceId).toBe(ids[0]);
    expect(hits[0]?.cosine).toBeGreaterThan(0);

    const byCode = await knowledge.search({
      query: 'NB-0042',
      sourceTypes: ['TOUR_TEMPLATE'],
      sourceIds: ids,
      k: 1,
    });
    expect(byCode[0]?.sourceId).toBe(ids[2]);

    const filtered = await knowledge.search({
      query: 'Hạ Long',
      sourceTypes: ['TOUR_TEMPLATE'],
      sourceIds: [ids[1]!],
    });
    expect(filtered.map((h) => h.sourceId)).toEqual([ids[1]]);
  });

  it('removes chunks when the source disappears', async () => {
    docs.set(ids[1]!, null);
    await indexer.indexSource({ sourceType: 'TOUR_TEMPLATE', sourceId: ids[1]!, action: 'UPSERT' });
    const left = await db.selectFrom('knowledgeChunk').select('id').where('sourceId', '=', ids[1]!).execute();
    expect(left).toEqual([]);
  });
});
