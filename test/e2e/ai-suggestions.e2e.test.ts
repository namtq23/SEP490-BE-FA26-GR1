import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { withTransaction } from '../../src/db/transaction.js';
import { setAiClientForTests } from '../../src/modules/ai/ai-client.provider.js';
import { createAiCore } from '../../src/modules/ai/ai-core.js';
import { createIndexer } from '../../src/modules/ai/indexer.js';
import { knowledgeSources } from '../../src/modules/ai/knowledge-sources.js';
import { toursRepository } from '../../src/modules/tours/tours.repository.js';
import { createFakeAiClient } from '../helpers/fake-ai-client.js';
import { demoDate, demoShiftDays } from './demo-dates.js';
import { createE2EContext, login, uniqueSuffix, type E2EContext } from './setup.js';

const AI_ENV = { AI_ENABLED: 'true', OPENAI_API_KEY: 'test-key', OPENAI_CHAT_MODEL: 'fake-chat' };

/**
 * BE-AIR-07: POST /tour-requests/:id/ai/suggestions — lọc SQL, điểm 5 phần, giá/khách do engine, model (giả) chỉ
 * viết lý do; lưu tour_request_suggestion, dùng lại khi chưa sửa yêu cầu; accept ghi accepted_at.
 */
describe('BE-AIR-07: trip suggestions', () => {
  let ctx: E2EContext;
  let sale: string;
  let saleId: number;
  let partnerId: number;
  let segmentId: number;
  let requestId: number;
  let emptyRequestId: number;
  let startDate: string;
  const tours: Record<'exact' | 'partial' | 'short' | 'elsewhere', number> = {
    exact: 0,
    partial: 0,
    short: 0,
    elsewhere: 0,
  };
  const area: Record<string, number> = {};
  const suffix = uniqueSuffix();
  const fake = createFakeAiClient();
  const saved: Record<string, string | undefined> = {};

  async function makeTour(name: string, dayAreas: string[], roomTypeId: number) {
    const db = ctx.database.db;
    return withTransaction(db, saleId, async (trx) => {
      const id = await toursRepository.create(trx, saleId, {
        name: `${name} ${suffix}`,
        durationDays: dayAreas.length,
        dayTitles: dayAreas,
      });
      const days = await toursRepository.days(trx, id);
      for (const [i, code] of dayAreas.entries()) {
        await trx
          .updateTable('tourDay')
          .set({ administrativeAreaId: area[code]! })
          .where('id', '=', days[i]!.id)
          .execute();
        await trx
          .insertInto('tourItem')
          .values(
            i === 0
              ? {
                  tourDayId: days[i]!.id,
                  itemOrder: 1,
                  description: 'Khách sạn',
                  serviceCategory: 'ACCOMMODATION',
                  quantity: 1,
                  unit: 'ROOM',
                  roomTypeId,
                }
              : {
                  tourDayId: days[i]!.id,
                  itemOrder: 1,
                  description: `Tham quan ${code}`,
                  serviceCategory: 'ATTRACTION',
                  quantity: 1,
                  unit: 'PAX',
                },
          )
          .execute();
      }
      await toursRepository.setStatus(trx, id, 'ACTIVE');
      return id;
    });
  }

  beforeAll(async () => {
    for (const k of Object.keys(AI_ENV)) saved[k] = process.env[k];
    Object.assign(process.env, AI_ENV);
    ctx = createE2EContext();
    setAiClientForTests(fake.client);
    sale = await login(ctx.app, 'SALE-01');
    const db = ctx.database.db;
    saleId = (
      await db
        .selectFrom('appUser')
        .select('id')
        .where('employeeCode', '=', 'SALE-01')
        .executeTakeFirstOrThrow()
    ).id;
    for (const a of await db
      .selectFrom('administrativeArea')
      .select(['id', 'code'])
      .where('code', 'in', ['HA-NOI', 'QUANG-NINH', 'NINH-BINH', 'DA-NANG'])
      .execute())
      area[a.code] = a.id;
    // Khởi hành 10/12 (2 đêm) của kịch bản demo, dời theo seed (xem demo-dates.ts) để giá còn hiệu lực.
    const shift = await demoShiftDays(db);
    startDate = demoDate('2026-12-10', shift);
    const room = await db
      .selectFrom('servicePrice')
      .select(['roomTypeId', 'marketSegmentId'])
      .where('roomTypeId', 'is not', null)
      .where('validFrom', '<=', startDate)
      .where('validTo', '>=', demoDate('2026-12-12', shift))
      .orderBy('id')
      .executeTakeFirstOrThrow();
    segmentId = room.marketSegmentId!;
    await db.updateTable('marketSegment').set({ markupMin: 12 }).where('id', '=', segmentId).execute();
    tours.exact = await makeTour('HN–HL–NB', ['HA-NOI', 'QUANG-NINH', 'NINH-BINH'], room.roomTypeId!);
    tours.partial = await makeTour(
      'Hạ Long – Ninh Bình',
      ['QUANG-NINH', 'QUANG-NINH', 'NINH-BINH'],
      room.roomTypeId!,
    );
    tours.short = await makeTour('Hà Nội – Hạ Long', ['HA-NOI', 'QUANG-NINH'], room.roomTypeId!);
    tours.elsewhere = await makeTour('Đà Nẵng', ['DA-NANG', 'DA-NANG', 'DA-NANG'], room.roomTypeId!);
    const indexer = createIndexer({
      db,
      core: createAiCore({
        db,
        env: {
          ...AI_ENV,
          AI_ENABLED: true,
          OPENAI_EMBEDDING_MODEL: 'fake-embed',
          AI_DAILY_TOKEN_BUDGET: 1e9,
        },
        client: fake.client,
      }),
      sources: knowledgeSources,
    });
    for (const id of Object.values(tours))
      await indexer.indexSource({ sourceType: 'TOUR_TEMPLATE', sourceId: id, action: 'UPSERT' });

    const partner = await request(ctx.app)
      .post('/api/v1/partners')
      .set('authorization', `Bearer ${sale}`)
      .send({ code: `SG-${suffix}`, name: `Suggest partner ${suffix}` })
      .expect(201);
    partnerId = partner.body.id;
    const create = (code: string, areaIds: number[]) =>
      request(ctx.app)
        .post('/api/v1/tour-requests')
        .set('authorization', `Bearer ${sale}`)
        .send({
          partnerAgentId: partnerId,
          requestCode: code,
          startDate,
          nights: 2,
          adultCount: 20,
          childCount: 0,
          areaIds,
          marketSegmentId: segmentId,
          budgetPerPerson: 500,
          budgetCurrency: 'USD',
          requirements: '2 khách ăn chay. Không shopping.',
        })
        .expect(201);
    requestId = (await create(`SG-${suffix}`, [area['HA-NOI']!, area['QUANG-NINH']!, area['NINH-BINH']!]))
      .body.id;
    // Tỉnh không có tour mẫu nào (Cà Mau) → không có ứng viên.
    const caMau = await db
      .selectFrom('administrativeArea')
      .select('id')
      .where('code', '=', 'CA-MAU')
      .executeTakeFirstOrThrow();
    emptyRequestId = (await create(`SG0-${suffix}`, [caMau.id])).body.id;

    fake.defaultChat('TourSuggestionReasons', (req) => {
      const ids = [...req.user.matchAll(/tourId (\d+)/g)].map((m) => Number(m[1]));
      return fake.json({
        candidates: [
          ...ids.map((id) => ({ tourId: id, reason: `Lý do ${id}`, differences: ['Thiếu bữa chay'] })),
          { tourId: 999_999_999, reason: 'bịa', differences: [] },
        ],
      });
    });
  });

  afterAll(async () => {
    setAiClientForTests();
    for (const [k, v] of Object.entries(saved)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
    if (!ctx) return;
    const db = ctx.database.db;
    const ids = Object.values(tours).filter(Boolean);
    await withTransaction(db, saleId, async (trx) => {
      await trx
        .deleteFrom('tourRequest')
        .where('id', 'in', [requestId, emptyRequestId].filter(Boolean))
        .execute();
      if (ids.length) {
        const days = await trx.selectFrom('tourDay').select('id').where('tourId', 'in', ids).execute();
        if (days.length)
          await trx
            .deleteFrom('tourItem')
            .where(
              'tourDayId',
              'in',
              days.map((d) => d.id),
            )
            .execute();
        await trx.deleteFrom('tourDay').where('tourId', 'in', ids).execute();
        await trx.deleteFrom('tour').where('id', 'in', ids).execute();
      }
      if (partnerId) await trx.deleteFrom('partnerAgent').where('id', '=', partnerId).execute();
    });
    if (ids.length) {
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
    }
    await ctx.database.close();
  });

  const suggest = (id: number, body: object = {}) =>
    request(ctx.app)
      .post(`/api/v1/tour-requests/${id}/ai/suggestions`)
      .set('authorization', `Bearer ${sale}`)
      .send(body);

  it('returns 3 ranked candidates with explainable scores, engine prices and model-written reasons', async () => {
    const res = await suggest(requestId).expect(200);
    const c = res.body.candidates;
    expect(c).toHaveLength(3);
    expect(c.map((x: { tourId: number }) => x.tourId)).toEqual([tours.exact, tours.partial, tours.short]);
    expect(c.map((x: { rank: number }) => x.rank)).toEqual([1, 2, 3]);
    expect(c[0].score).toBeGreaterThan(c[1].score);
    expect(c[0].scoreParts).toMatchObject({ area: 1, days: 1, stars: 0.5, market: 0 });
    expect(c[1].scoreParts.area).toBeCloseTo(0.6667, 3);
    expect(c[2].scoreParts.days).toBe(0.5);
    expect(c[0].estimate).toMatchObject({
      currency: 'USD',
      paying: 19, // yêu cầu 20 người đã gồm FOC → 19 + 1
      foc: 1,
      missingPriceCount: 2,
      // Còn dòng thiếu giá → giá là mức sàn, chưa kết luận được "vừa ngân sách".
      withinBudget: null,
    });
    expect(c[0].estimate.pricePerPerson).toBeGreaterThan(0);
    expect(c[0].estimate.budgetGap).toBeCloseTo(c[0].estimate.pricePerPerson - 500, 2);
    expect(c[0]).toMatchObject({
      kind: 'TEMPLATE',
      reason: `Lý do ${tours.exact}`,
      differences: ['Thiếu bữa chay'],
    });
    expect(res.body.excluded).toEqual({ tooFewMatches: false, note: null });
    // Model không thấy giá; tour ngoài khu vực không bao giờ được gợi ý.
    const prompt = fake.chatCalls.at(-1)!.user;
    expect(prompt).not.toMatch(/USD|500/);
    expect(c.some((x: { tourId: number }) => x.tourId === tours.elsewhere)).toBe(false);
    const rows = await ctx.database.db
      .selectFrom('tourRequestSuggestion')
      .select('tourId')
      .where('tourRequestId', '=', requestId)
      .execute();
    expect(rows).toHaveLength(3);
  });

  it('reuses saved results until the request changes', async () => {
    const calls = fake.chatCalls.length;
    const again = await suggest(requestId).expect(200);
    expect(fake.chatCalls.length).toBe(calls);
    expect(again.body.candidates).toHaveLength(3);
    const viewed = await request(ctx.app)
      .get(`/api/v1/tour-requests/${requestId}/ai/suggestions`)
      .set('authorization', `Bearer ${sale}`)
      .expect(200);
    expect(viewed.body.candidates.map((x: { tourId: number }) => x.tourId)).toEqual(
      again.body.candidates.map((x: { tourId: number }) => x.tourId),
    );
    await request(ctx.app)
      .patch(`/api/v1/tour-requests/${requestId}`)
      .set('authorization', `Bearer ${sale}`)
      .send({ budgetPerPerson: 1 })
      .expect(200);
    const fresh = await suggest(requestId).expect(200);
    expect(fake.chatCalls.length).toBe(calls + 1);
    expect(fresh.body.candidates[0].estimate.withinBudget).toBe(false);
  });

  it('records the accepted candidate', async () => {
    await request(ctx.app)
      .post(`/api/v1/tour-requests/${requestId}/ai/suggestions/${tours.exact}/accept`)
      .set('authorization', `Bearer ${sale}`)
      .expect(204);
    const rows = await ctx.database.db
      .selectFrom('tourRequestSuggestion')
      .select(['tourId', 'acceptedAt'])
      .where('tourRequestId', '=', requestId)
      .where('acceptedAt', 'is not', null)
      .execute();
    expect(rows.map((r) => r.tourId)).toEqual([tours.exact]);
    await request(ctx.app)
      .post(`/api/v1/tour-requests/${requestId}/ai/suggestions/${tours.elsewhere}/accept`)
      .set('authorization', `Bearer ${sale}`)
      .expect(404);
  });

  it('says so when no template shares an area', async () => {
    const res = await suggest(emptyRequestId).expect(200);
    expect(res.body.candidates).toEqual([]);
    expect(res.body.excluded.tooFewMatches).toBe(true);
  });
});
