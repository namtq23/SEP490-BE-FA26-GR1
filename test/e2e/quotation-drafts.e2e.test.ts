import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { withTransaction } from '../../src/db/transaction.js';
import { createE2EContext, login, uniqueSuffix, type E2EContext } from './setup.js';

/** 0019: nháp form "Tạo báo giá cho đoàn" lưu trên server, chỉ người tạo thấy. */
describe('Quotation form drafts (0019)', () => {
  let ctx: E2EContext;
  let sale: string;
  let other: string;
  let tourId: number;
  const suffix = uniqueSuffix();
  const as = (token: string) => (r: request.Test) => r.set('authorization', `Bearer ${token}`);

  beforeAll(async () => {
    ctx = createE2EContext();
    sale = await login(ctx.app, 'SALE-01');
    other = await login(ctx.app, 'QT-ADMIN');
    const tour = await as(sale)(request(ctx.app).post('/api/v1/tours'))
      .send({ name: `Draft ${suffix}`, durationDays: 1, dayTitles: ['A'] })
      .expect(201);
    tourId = tour.body.id;
  });
  afterAll(async () => {
    if (ctx && tourId)
      await withTransaction(ctx.database.db, 2, async (trx) => {
        await trx.deleteFrom('quotationDraft').where('tourId', '=', tourId).execute();
        await trx.deleteFrom('tourDay').where('tourId', '=', tourId).execute();
        await trx.deleteFrom('tour').where('id', '=', tourId).execute();
      });
    await ctx?.database.close();
  });

  it('saves, overwrites, lists and deletes the caller draft', async () => {
    const url = `/api/v1/tours/${tourId}/quotation-draft`;
    expect((await as(sale)(request(ctx.app).get(url)).expect(200)).body).toBeNull();
    await as(sale)(request(ctx.app).put(url))
      .send({ payload: { paying: 20 } })
      .expect(200);
    const saved = await as(sale)(request(ctx.app).put(url))
      .send({ payload: { paying: 25, foc: 1 } })
      .expect(200);
    expect(saved.body).toMatchObject({ tourId, payload: { paying: 25, foc: 1 } });
    const list = await as(sale)(request(ctx.app).get('/api/v1/quotation-drafts')).expect(200);
    expect(list.body.find((d: { tourId: number }) => d.tourId === tourId)).toMatchObject({
      tourName: `Draft ${suffix}`,
      tourCode: `TM-${String(tourId).padStart(4, '0')}`,
    });
    // Tour đang Nháp của SALE-01 → người khác không thấy, không lưu nháp được.
    await as(other)(request(ctx.app).put(url)).send({ payload: {} }).expect(404);
    await as(sale)(request(ctx.app).delete(url)).expect(204);
    expect((await as(sale)(request(ctx.app).get(url)).expect(200)).body).toBeNull();
  });
  it('validates the payload', async () => {
    await as(sale)(request(ctx.app).put(`/api/v1/tours/${tourId}/quotation-draft`))
      .send({ payload: [1, 2] })
      .expect(400);
  });
});
