import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { withTransaction } from '../../src/db/transaction.js';
import { createE2EContext, login, uniqueSuffix, type E2EContext } from './setup.js';

/** Đổi thứ tự / chèn ngày: nội dung từng ngày (tiêu đề, mô tả, dịch vụ + thứ tự dịch vụ) đi theo ngày. */
describe('Tour day order', () => {
  let ctx: E2EContext;
  let sale: string;
  let other: string;
  let tourId: number;
  const suffix = uniqueSuffix();
  const as = (token: string) => (r: request.Test) => r.set('authorization', `Bearer ${token}`);
  const svc = (d: string) => ({ description: d, serviceCategory: 'DINING', quantity: 1, unit: 'PAX' });
  const summary = (body: {
    days: { title: string | null; description: string | null; items: { description: string }[] }[];
  }) => body.days.map((d) => [d.title, d.description, d.items.map((i) => i.description)]);

  beforeAll(async () => {
    ctx = createE2EContext();
    sale = await login(ctx.app, 'SALE-01');
    other = await login(ctx.app, 'QT-ADMIN');
    const r = await as(sale)(request(ctx.app).post('/api/v1/tours'))
      .send({ name: `Order ${suffix}`, durationDays: 5, dayTitles: ['D1', 'D2', 'D3', 'D4', 'D5'] })
      .expect(201);
    tourId = r.body.id;
    // Ngày 2 và 5 có nhiều dịch vụ để kiểm tra giữ thứ tự dịch vụ khi chuyển.
    for (const [day, items] of [
      [2, [svc('B-1'), svc('B-2')]],
      [5, [svc('E-1'), svc('E-2'), svc('E-3')]],
      [3, [svc('C-1')]],
    ] as const)
      await as(sale)(request(ctx.app).put(`/api/v1/tours/${tourId}/days/${day}`))
        .send({ title: `D${day}`, description: `mô tả ${day}`, items })
        .expect(200);
  });
  afterAll(async () => {
    if (ctx && tourId)
      await withTransaction(ctx.database.db, 2, async (trx) => {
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
    await ctx?.database.close();
  });

  it('swaps day 2 and day 5 keeping each day content and service order', async () => {
    const r = await as(sale)(request(ctx.app).put(`/api/v1/tours/${tourId}/days/order`))
      .send({ order: [1, 5, 3, 4, 2] })
      .expect(200);
    expect(summary(r.body)).toEqual([
      ['D1', null, []],
      ['D5', 'mô tả 5', ['E-1', 'E-2', 'E-3']],
      ['D3', 'mô tả 3', ['C-1']],
      ['D4', null, []],
      ['D2', 'mô tả 2', ['B-1', 'B-2']],
    ]);
  });
  it('inserts a blank day in the middle and shifts later days down', async () => {
    const r = await as(sale)(request(ctx.app).post(`/api/v1/tours/${tourId}/days`))
      .send({ at: 2 })
      .expect(200);
    expect(r.body.durationDays).toBe(6);
    expect(summary(r.body)).toEqual([
      ['D1', null, []],
      [null, null, []],
      ['D5', 'mô tả 5', ['E-1', 'E-2', 'E-3']],
      ['D3', 'mô tả 3', ['C-1']],
      ['D4', null, []],
      ['D2', 'mô tả 2', ['B-1', 'B-2']],
    ]);
  });
  it('deletes a middle day with its services and shifts later days up', async () => {
    const r = await as(sale)(request(ctx.app).delete(`/api/v1/tours/${tourId}/days/3`)).expect(200);
    expect(r.body.durationDays).toBe(5);
    expect(summary(r.body)).toEqual([
      ['D1', null, []],
      [null, null, []],
      ['D3', 'mô tả 3', ['C-1']],
      ['D4', null, []],
      ['D2', 'mô tả 2', ['B-1', 'B-2']],
    ]);
    // Dịch vụ của ngày bị xoá không còn trong DB.
    const left = await ctx.database.db
      .selectFrom('tourItem as i')
      .innerJoin('tourDay as d', 'd.id', 'i.tourDayId')
      .select('i.description')
      .where('d.tourId', '=', tourId)
      .execute();
    expect(left.map((i) => i.description).sort()).toEqual(['B-1', 'B-2', 'C-1']);
    const last = await as(sale)(request(ctx.app).delete(`/api/v1/tours/${tourId}/days/5`)).expect(200);
    expect(summary(last.body).map((d) => d[0])).toEqual(['D1', null, 'D3', 'D4']);
  });
  it('rejects bad orders and non-owners', async () => {
    const url = `/api/v1/tours/${tourId}/days/order`;
    await as(sale)(request(ctx.app).put(url))
      .send({ order: [1, 1, 2, 3, 4, 5] })
      .expect(422);
    await as(sale)(request(ctx.app).put(url))
      .send({ order: [1, 2, 3] })
      .expect(422);
    await as(sale)(request(ctx.app).post(`/api/v1/tours/${tourId}/days`))
      .send({ at: 9 })
      .expect(422);
    // Tour Nháp của SALE-01 → người khác thấy 404.
    await as(other)(request(ctx.app).put(url))
      .send({ order: [1, 2, 3, 4, 5, 6] })
      .expect(404);
  });
});
