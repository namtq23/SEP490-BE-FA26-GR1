import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { withTransaction } from '../../src/db/transaction.js';
import { planningContext } from '../../src/modules/ai/ait/planning-context.js';
import { tourRequestsRepository } from '../../src/modules/tour-requests/tour-requests.repository.js';
import { createE2EContext, login, uniqueSuffix, type E2EContext } from './setup.js';

/**
 * Lịch trình khách gửi nhập tay chưa ghi tỉnh từng ngày: yêu cầu chỉ có một tỉnh/thành thì mọi ngày lấy tỉnh đó;
 * có nhiều tỉnh thì vẫn báo cần bổ sung tỉnh (không đoán).
 */
describe('AIT FROM_CUSTOMER day area fallback', () => {
  let ctx: E2EContext;
  let sale: string;
  let actor: number;
  let partnerId: number;
  let areaIds: number[];
  let segmentId: number;
  const created: number[] = [];
  const suffix = uniqueSuffix();
  const days = [1, 2, 3].map((dayNumber) => ({
    dayNumber,
    title: `Ngày ${dayNumber}`,
    places: [],
    meals: [],
  }));

  const createRequest = async (areas: number[], code: string) => {
    const res = await request(ctx.app)
      .post('/api/v1/tour-requests')
      .set('authorization', `Bearer ${sale}`)
      .send({
        partnerAgentId: partnerId,
        requestCode: `${code}-${suffix}`,
        startDate: '2027-03-22',
        nights: 2,
        adultCount: 18,
        childCount: 0,
        areaIds: areas,
        marketSegmentId: segmentId,
        extraction: { itinerary: days },
      })
      .expect(201);
    created.push(res.body.id);
    return (await tourRequestsRepository.get(ctx.database.db, res.body.id))!;
  };

  beforeAll(async () => {
    ctx = createE2EContext();
    sale = await login(ctx.app, 'SALE-01');
    const db = ctx.database.db;
    actor = (
      await db
        .selectFrom('appUser')
        .select('id')
        .where('email', '=', 'sale01@bbk.local')
        .executeTakeFirstOrThrow()
    ).id;
    const partner = await request(ctx.app)
      .post('/api/v1/partners')
      .set('authorization', `Bearer ${sale}`)
      .send({ code: `PTN-AREA-${suffix}`, name: `Partner area ${suffix}` })
      .expect(201);
    partnerId = partner.body.id;
    areaIds = (await db.selectFrom('administrativeArea').select('id').orderBy('id').limit(2).execute()).map(
      (a) => a.id,
    );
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

  it('uses the only province of the request for days typed without one', async () => {
    const r = await createRequest([areaIds[0]!], 'YC-AREA-1');
    const context = await planningContext(ctx.database.db, actor, r, {
      mode: 'FROM_CUSTOMER',
      applyFixes: true,
    });
    expect(context.rules.expectedAreas.map((d) => d.areaId)).toEqual([areaIds[0], areaIds[0], areaIds[0]]);
  });

  it('still asks for the province when the request has several', async () => {
    const r = await createRequest(areaIds, 'YC-AREA-2');
    await expect(
      planningContext(ctx.database.db, actor, r, { mode: 'FROM_CUSTOMER', applyFixes: true }),
    ).rejects.toThrow('Chưa xác định được khu vực ngày 1');
  });
});
