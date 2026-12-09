import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import { createE2EContext, login, uniqueSuffix, type E2EContext } from './setup.js';

/** BE-AIT-12: cấu hình thị trường gần nhau (user.admin), cặp lưu một lần và đọc theo cả hai chiều. */
describe('AIT market affinity configuration', () => {
  let ctx: E2EContext;
  let admin: string;
  let sale: string;
  const markets: number[] = [];
  beforeAll(async () => {
    process.env.AI_ENABLED = 'true';
    process.env.AIT_ENABLED = 'true';
    // Không gọi model thật: CI không có khoá, chỉ cần cấu hình AI hợp lệ.
    process.env.OPENAI_API_KEY ||= 'test';
    process.env.OPENAI_CHAT_MODEL ||= 'fake';
    ctx = createE2EContext();
    admin = await login(ctx.app, 'admin@bbk.local');
    sale = await login(ctx.app, 'SALE-01');
    const suffix = uniqueSuffix();
    for (const code of ['A', 'B']) {
      const row = await ctx.database.db
        .insertInto('marketSegment')
        .values({ code: `AFF-${code}-${suffix}`.slice(0, 20), name: `[MẪU TEST] Affinity ${code}` })
        .returning('id')
        .executeTakeFirstOrThrow();
      markets.push(Number(row.id));
    }
  });
  afterAll(async () => {
    if (markets.length)
      await ctx.database.db.deleteFrom('marketSegment').where('id', 'in', markets).execute();
    await ctx?.database.close();
  });
  const api = (token: string) => ({
    get: () => request(ctx.app).get('/api/v1/ai/market-affinities').set('authorization', `Bearer ${token}`),
    put: (body: object) =>
      request(ctx.app).put('/api/v1/ai/market-affinities').set('authorization', `Bearer ${token}`).send(body),
    del: (id: number) =>
      request(ctx.app).delete(`/api/v1/ai/market-affinities/${id}`).set('authorization', `Bearer ${token}`),
  });

  it('is limited to user.admin', async () => {
    await request(ctx.app).get('/api/v1/ai/market-affinities').expect(401);
    await api(sale).get().expect(403);
    await api(sale).put({ marketAId: markets[0], marketBId: markets[1], weight: 0.5 }).expect(403);
  });
  it('stores one row per pair whatever the order, updates the weight and deletes it', async () => {
    const [a, b] = markets as [number, number];
    await api(admin).put({ marketAId: b, marketBId: a, weight: 0.7 }).expect(200);
    const updated = await api(admin).put({ marketAId: a, marketBId: b, weight: 0.5 }).expect(200);
    const pairs = updated.body.filter(
      (p: { marketA: { id: number }; marketB: { id: number } }) => p.marketA.id === a && p.marketB.id === b,
    );
    expect(pairs).toHaveLength(1);
    expect(pairs[0].weight).toBe(0.5);
    await api(admin).del(pairs[0].id).expect(204);
    await api(admin).del(pairs[0].id).expect(404);
  });
  it('rejects a pair of the same market, unknown markets and out-of-range weights', async () => {
    const [a] = markets as [number];
    await api(admin).put({ marketAId: a, marketBId: a, weight: 0.5 }).expect(422);
    await api(admin).put({ marketAId: a, marketBId: 999999999, weight: 0.5 }).expect(404);
    await api(admin).put({ marketAId: a, marketBId: markets[1], weight: 1.5 }).expect(400);
    await api(admin).put({ marketAId: a, marketBId: markets[1], weight: 0 }).expect(400);
  });
});
