import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { withTransaction } from '../../src/db/transaction.js';
import { createE2EContext, login, uniqueSuffix, type E2EContext } from './setup.js';

/** BE-AIR-03: trường mới của yêu cầu tour + tỉnh/thành (tour_request_area) qua /tour-requests. */
describe('BE-AIR-03: tour request AI fields', () => {
  let ctx: E2EContext;
  let sale: string;
  let partnerId: number;
  let areaIds: number[];
  let starTierId: number;
  let segmentId: number;
  const created: number[] = [];
  const suffix = uniqueSuffix();
  const api = () => request(ctx.app);
  const auth = (r: request.Test) => r.set('authorization', `Bearer ${sale}`);

  beforeAll(async () => {
    ctx = createE2EContext();
    sale = await login(ctx.app, 'SALE-01');
    const db = ctx.database.db;
    const partner = await auth(api().post('/api/v1/partners'))
      .send({ code: `PTN-AI-${suffix}`, name: `Partner AI ${suffix}` })
      .expect(201);
    partnerId = partner.body.id;
    areaIds = (await db.selectFrom('administrativeArea').select('id').orderBy('id').limit(3).execute()).map(
      (a) => a.id,
    );
    starTierId = (await db.selectFrom('starTier').select('id').orderBy('id').executeTakeFirstOrThrow()).id;
    segmentId = (await db.selectFrom('marketSegment').select('id').orderBy('id').executeTakeFirstOrThrow())
      .id;
  });

  afterAll(async () => {
    if (!ctx) return;
    await withTransaction(ctx.database.db, 1, async (trx) => {
      if (created.length) await trx.deleteFrom('tourRequest').where('id', 'in', created).execute();
      if (partnerId) await trx.deleteFrom('partnerAgent').where('id', '=', partnerId).execute();
    });
    await ctx.database.close();
  });

  it('creates a request with the new fields and areas', async () => {
    const res = await auth(api().post('/api/v1/tour-requests'))
      .send({
        partnerAgentId: partnerId,
        requestCode: `YC-AI-${suffix}`,
        startDate: '2027-01-20',
        endDate: '2027-01-23',
        nights: 3,
        adultCount: 30,
        childCount: 0,
        guideCount: 2,
        areaIds,
        starTierId,
        marketSegmentId: segmentId,
        budgetPerPerson: 180,
        budgetCurrency: 'usd',
        sourceText: '30位台灣旅客 + 2位領隊',
        extraction: { language: 'zh-TW', guests: { adults: 30 } },
        requirements: '3 khách ăn chay.',
      })
      .expect(201);
    created.push(res.body.id);
    expect(res.body).toMatchObject({
      endDate: '2027-01-23',
      nights: 3,
      guideCount: 2,
      starTierId,
      marketSegmentId: segmentId,
      budgetPerPerson: 180,
      budgetCurrency: 'USD',
      sourceText: '30位台灣旅客 + 2位領隊',
      extraction: { language: 'zh-TW', guests: { adults: 30 } },
      areaIds,
    });
    expect(res.body.areas).toHaveLength(3);
    expect(res.body.updatedAt).toBeTruthy();
  });

  it('replaces areas and bumps updatedAt on PATCH; list shows areas', async () => {
    const id = created[0]!;
    const before = (await auth(api().get(`/api/v1/tour-requests/${id}`)).expect(200)).body;
    const res = await auth(api().patch(`/api/v1/tour-requests/${id}`))
      .send({ areaIds: [areaIds[1]] })
      .expect(200);
    expect(res.body.areaIds).toEqual([areaIds[1]]);
    expect(new Date(res.body.updatedAt).getTime()).toBeGreaterThan(new Date(before.updatedAt).getTime());
    const list = await auth(
      api()
        .get('/api/v1/tour-requests')
        .query({ search: `YC-AI-${suffix}` }),
    ).expect(200);
    expect(list.body.data[0]).toMatchObject({ id, areaIds: [areaIds[1]] });
  });

  it('keeps old-style requests working (new columns null, no areas)', async () => {
    const res = await auth(api().post('/api/v1/tour-requests'))
      .send({ partnerAgentId: partnerId, requestCode: `YC-OLD-${suffix}`, adultCount: 10 })
      .expect(201);
    created.push(res.body.id);
    expect(res.body).toMatchObject({ endDate: null, nights: null, areaIds: [], areas: [], extraction: null });
  });

  it('rejects an end date before the start date and unknown areas', async () => {
    await auth(api().post('/api/v1/tour-requests'))
      .send({
        partnerAgentId: partnerId,
        requestCode: `YC-BAD-${suffix}`,
        adultCount: 5,
        startDate: '2027-02-10',
        endDate: '2027-02-01',
      })
      .expect(400);
    await auth(api().post('/api/v1/tour-requests'))
      .send({
        partnerAgentId: partnerId,
        requestCode: `YC-BAD2-${suffix}`,
        adultCount: 5,
        areaIds: [99_999_999],
      })
      .expect(422);
  });
});
