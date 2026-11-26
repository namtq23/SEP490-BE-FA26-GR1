import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { withTransaction } from '../../src/db/transaction.js';
import { createAiCore } from '../../src/modules/ai/ai-core.js';
import { createIndexer } from '../../src/modules/ai/indexer.js';
import { knowledgeSources } from '../../src/modules/ai/knowledge-sources.js';
import { toursRepository } from '../../src/modules/tours/tours.repository.js';
import { createFakeAiClient } from '../helpers/fake-ai-client.js';
import { createE2EContext, login, uniqueSuffix, type E2EContext } from './setup.js';

/**
 * BE-AIR-05: chia sẻ tour (ACTIVE) → việc nhúng tạo cùng transaction → worker dựng tài liệu chuyến (không giá)
 * và nhúng; gỡ chia sẻ → xoá đoạn. Client AI giả.
 */
describe('BE-AIR-05: trip documents', () => {
  let ctx: E2EContext;
  let sale: string;
  let saleId: number;
  let tourId: number;
  const suffix = uniqueSuffix();
  const fake = createFakeAiClient();
  const env = {
    AI_ENABLED: true,
    OPENAI_API_KEY: 'k',
    OPENAI_CHAT_MODEL: 'fake-chat',
    OPENAI_EMBEDDING_MODEL: 'fake-embed',
    AI_DAILY_TOKEN_BUDGET: 1_000_000_000,
  };
  const api = () => request(ctx.app);
  const auth = (r: request.Test) => r.set('authorization', `Bearer ${sale}`);

  beforeAll(async () => {
    ctx = createE2EContext();
    sale = await login(ctx.app, 'SALE-01');
    const db = ctx.database.db;
    saleId = (
      await db
        .selectFrom('appUser')
        .select('id')
        .where('employeeCode', '=', 'SALE-01')
        .executeTakeFirstOrThrow()
    ).id;
    await withTransaction(db, saleId, async (trx) => {
      tourId = await toursRepository.create(trx, saleId, {
        name: `Hạ Long du thuyền ${suffix}`,
        durationDays: 2,
        dayTitles: ['Hà Nội → Hạ Long', 'Vịnh Hạ Long'],
      });
      const days = await toursRepository.days(trx, tourId);
      await trx
        .insertInto('tourItem')
        .values([
          {
            tourDayId: days[0]!.id,
            itemOrder: 1,
            description: 'Xe đón sân bay',
            serviceCategory: 'TRANSPORT',
            quantity: 1,
            unit: 'TRIP',
          },
          {
            tourDayId: days[1]!.id,
            itemOrder: 1,
            description: 'Du thuyền ngủ đêm',
            serviceCategory: 'ATTRACTION',
            quantity: 1,
            unit: 'PAX',
            meals: [],
          },
        ])
        .execute();
    });
  });

  afterAll(async () => {
    if (!ctx) return;
    const db = ctx.database.db;
    await db
      .deleteFrom('knowledgeChunk')
      .where('sourceType', '=', 'TOUR_TEMPLATE')
      .where('sourceId', '=', tourId)
      .execute();
    await db
      .deleteFrom('aiIndexJob')
      .where('sourceType', '=', 'TOUR_TEMPLATE')
      .where('sourceId', '=', tourId)
      .execute();
    await withTransaction(db, saleId, async (trx) => {
      const days = await trx.selectFrom('tourDay').select('id').where('tourId', '=', tourId).execute();
      if (days.length)
        await trx
          .deleteFrom('tourItem')
          .where(
            'tourDayId',
            'in',
            days.map((d) => d.id),
          )
          .execute();
      await trx.deleteFrom('tourDay').where('tourId', '=', tourId).execute();
      await trx.deleteFrom('tour').where('id', '=', tourId).execute();
    });
    await ctx.database.close();
  });

  const pending = () =>
    ctx.database.db
      .selectFrom('aiIndexJob')
      .select(['action', 'status'])
      .where('sourceType', '=', 'TOUR_TEMPLATE')
      .where('sourceId', '=', tourId)
      .where('status', '=', 'PENDING')
      .execute();

  const index = () =>
    createIndexer({
      db: ctx.database.db,
      core: createAiCore({ db: ctx.database.db, env, client: fake.client }),
      sources: knowledgeSources,
    }).indexSource({ sourceType: 'TOUR_TEMPLATE', sourceId: tourId, action: 'UPSERT' });

  it('queues an index job when the tour is shared, and indexes a price-free trip document', async () => {
    await auth(api().patch(`/api/v1/tours/${tourId}/status`))
      .send({ status: 'ACTIVE' })
      .expect(200);
    expect(await pending()).toEqual([{ action: 'UPSERT', status: 'PENDING' }]);
    await expect(index()).resolves.toMatchObject({ deleted: false, embedded: 1 });
    const chunk = await ctx.database.db
      .selectFrom('knowledgeChunk')
      .select(['title', 'content', 'metadata'])
      .where('sourceType', '=', 'TOUR_TEMPLATE')
      .where('sourceId', '=', tourId)
      .executeTakeFirstOrThrow();
    expect(chunk.title).toBe(`[Tour] Hạ Long du thuyền ${suffix}`);
    expect(chunk.content).toContain('Ngày 2 · Vịnh Hạ Long');
    expect(chunk.content).toContain('Du thuyền ngủ đêm');
    expect(chunk.content).not.toMatch(/USD|VND|\$/);
    expect(chunk.metadata).toMatchObject({ kind: 'TEMPLATE', tourId, days: 2, nights: 1, confirmedCount: 0 });
  });

  it('queues the tour for reindex from the admin endpoint', async () => {
    const admin = await login(ctx.app, 'QT-ADMIN');
    const prev = { ...process.env };
    // Route chỉ mở khi AI bật: dựng app riêng với AI_ENABLED.
    Object.assign(process.env, { AI_ENABLED: 'true', OPENAI_API_KEY: 'k', OPENAI_CHAT_MODEL: 'fake-chat' });
    const on = createE2EContext();
    process.env = prev;
    try {
      const res = await request(on.app)
        .post('/api/v1/ai/admin/reindex')
        .set('authorization', `Bearer ${admin}`)
        .send({ sourceTypes: ['TOUR_TEMPLATE'] })
        .expect(200);
      expect(res.body.queued).toBeGreaterThanOrEqual(1);
      expect(await pending()).toHaveLength(1);
      await request(on.app)
        .post('/api/v1/ai/admin/reindex')
        .set('authorization', `Bearer ${sale}`)
        .send({ sourceTypes: ['TOUR_TEMPLATE'] })
        .expect(403);
    } finally {
      await on.database.close();
    }
  });

  it('removes the chunks once the tour is no longer shared', async () => {
    await auth(api().patch(`/api/v1/tours/${tourId}/status`))
      .send({ status: 'DRAFT' })
      .expect(200);
    await expect(index()).resolves.toMatchObject({ deleted: true });
    const left = await ctx.database.db
      .selectFrom('knowledgeChunk')
      .select('id')
      .where('sourceType', '=', 'TOUR_TEMPLATE')
      .where('sourceId', '=', tourId)
      .execute();
    expect(left).toEqual([]);
  });
});
