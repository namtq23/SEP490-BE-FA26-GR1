import { describe, expect, it, vi } from 'vitest';
import { chunkText, estimateTokens, sha256 } from './chunker.js';
import { createIndexer, planChunks } from './indexer.js';
import type { KnowledgeRepository } from './knowledge.repository.js';
import type { AiIndexJobRepository } from './ai-index-job.repository.js';
import type { SourceDoc } from './knowledge.types.js';
import { rrf } from './rrf.js';

describe('rrf', () => {
  it('sums 1/(60+rank) across lists and ranks items found by both first', () => {
    const vector = [{ id: 1 }, { id: 2 }, { id: 3 }];
    const text = [{ id: 3 }, { id: 4 }];
    const out = rrf([vector, text]);
    expect(out.map((o) => o.item.id)).toEqual([3, 1, 2, 4]);
    expect(out[0]!.score).toBeCloseTo(1 / 63 + 1 / 61, 10);
    expect(out[1]!.score).toBeCloseTo(1 / 61, 10);
  });

  it('breaks ties by id so results are stable', () => {
    expect(rrf([[{ id: 9 }], [{ id: 5 }]]).map((o) => o.item.id)).toEqual([5, 9]);
  });
});

describe('chunker', () => {
  it('estimates CJK as one token per character', () => {
    expect(estimateTokens('河內下龍灣')).toBe(5);
    expect(estimateTokens('abcdefgh')).toBe(2);
  });

  it('keeps short text in one chunk and splits long text with overlap', () => {
    expect(chunkText('Ngày 1 · Hà Nội\nNgày 2 · Hạ Long')).toEqual(['Ngày 1 · Hà Nội\nNgày 2 · Hạ Long']);
    const lines = Array.from({ length: 60 }, (_, i) => `Ngày ${i + 1} · ${'tham quan '.repeat(10)}`);
    const chunks = chunkText(lines.join('\n'), 200, 40);
    expect(chunks.length).toBeGreaterThan(1);
    for (const c of chunks) expect(estimateTokens(c)).toBeLessThanOrEqual(200 + 30);
    const lastOfFirst = chunks[0]!.split('\n').at(-1)!;
    expect(chunks[1]!.startsWith(lastOfFirst)).toBe(true);
  });

  it('hard-splits one very long line', () => {
    const chunks = chunkText('x'.repeat(10_000), 500, 50);
    expect(chunks.length).toBeGreaterThan(4);
  });
});

const doc = (title: string, text: string): SourceDoc => ({
  title,
  metadata: { tourId: 1 },
  sections: [{ text }],
});

function setupIndexer(existing: { chunkNo: number; contentHash: string }[], built: SourceDoc | null) {
  const repo = {
    existingHashes: vi.fn(async () => existing),
    upsertChunk: vi.fn(async () => {}),
    touchChunk: vi.fn(async () => {}),
    removeChunks: vi.fn(async () => {}),
  };
  const jobs = {
    claim: vi.fn(async () => [
      { id: 5, sourceType: 'TOUR_TEMPLATE', sourceId: 1, action: 'UPSERT', attempts: 1 },
    ]),
    markDone: vi.fn(async () => {}),
    markFailed: vi.fn(async () => {}),
  };
  const embed = vi.fn(async (texts: string[]) => texts.map(() => [0.1, 0.2]));
  const db = { transaction: () => ({ execute: (fn: (t: unknown) => Promise<unknown>) => fn('trx') }) };
  const build = vi.fn(async () => built);
  const indexer = createIndexer({
    db: db as never,
    core: { embed },
    sources: { TOUR_TEMPLATE: { build, listIds: async () => [1] } },
    repo: repo as unknown as KnowledgeRepository,
    jobs: jobs as unknown as AiIndexJobRepository,
  });
  return { indexer, repo, jobs, embed, build };
}

describe('indexer', () => {
  it('embeds only chunks whose content hash changed and trims extra chunks', async () => {
    const d = doc('Tour A', 'Ngày 1 · Hà Nội');
    const [planned] = planChunks(d);
    const unchanged = setupIndexer(
      [
        { chunkNo: 0, contentHash: planned!.contentHash },
        { chunkNo: 1, contentHash: 'x' },
      ],
      d,
    );
    const r = await unchanged.indexer.indexSource({
      sourceType: 'TOUR_TEMPLATE',
      sourceId: 1,
      action: 'UPSERT',
    });
    expect(r).toEqual({ embedded: 0, kept: 1, deleted: false });
    expect(unchanged.embed).toHaveBeenCalledWith([], expect.anything());
    expect(unchanged.repo.touchChunk).toHaveBeenCalledTimes(1);
    expect(unchanged.repo.removeChunks).toHaveBeenCalledWith('trx', 'TOUR_TEMPLATE', 1, 1);

    const changed = setupIndexer([{ chunkNo: 0, contentHash: sha256('old') }], d);
    await changed.indexer.indexSource({ sourceType: 'TOUR_TEMPLATE', sourceId: 1, action: 'UPSERT' });
    expect(changed.embed).toHaveBeenCalledWith(['Ngày 1 · Hà Nội'], { requestRef: 'TOUR_TEMPLATE:1' });
    expect(changed.repo.upsertChunk).toHaveBeenCalledWith(
      'trx',
      expect.objectContaining({
        chunkNo: 0,
        title: 'Tour A',
        embedding: [0.1, 0.2],
        metadata: { tourId: 1 },
      }),
    );
  });

  it('deletes all chunks when the source is gone or the job is a DELETE', async () => {
    const gone = setupIndexer([], null);
    await expect(
      gone.indexer.indexSource({ sourceType: 'TOUR_TEMPLATE', sourceId: 1, action: 'UPSERT' }),
    ).resolves.toMatchObject({ deleted: true });
    expect(gone.repo.removeChunks).toHaveBeenCalledWith(expect.anything(), 'TOUR_TEMPLATE', 1, 0);

    const del = setupIndexer([], doc('x', 'y'));
    await del.indexer.indexSource({ sourceType: 'TOUR_TEMPLATE', sourceId: 1, action: 'DELETE' });
    expect(del.build).not.toHaveBeenCalled();
  });

  it('marks a job done, or failed with the error, without stopping the batch', async () => {
    const ok = setupIndexer([], doc('A', 'B'));
    await expect(ok.indexer.runBatch()).resolves.toEqual({ claimed: 1, done: 1, failed: 0 });
    expect(ok.jobs.markDone).toHaveBeenCalledWith(expect.anything(), 5);

    const bad = setupIndexer([], doc('A', 'B'));
    bad.embed.mockRejectedValueOnce(new Error('upstream'));
    await expect(bad.indexer.runBatch()).resolves.toEqual({ claimed: 1, done: 0, failed: 1 });
    expect(bad.jobs.markFailed).toHaveBeenCalledWith(expect.anything(), 5, 'upstream');
  });
});
