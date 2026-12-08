import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { withTransaction } from '../../src/db/transaction.js';
import { createE2EContext, login, uniqueSuffix, type E2EContext } from './setup.js';

describe('UC-T02: partner tour requests', () => {
  let ctx: E2EContext;
  let sale: string;
  let staff: string;
  let partnerId: number;
  let requestId: number;
  let tourId: number;
  const suffix = uniqueSuffix();
  const partnerCode = `PTN-${suffix}`;
  const requestCode = `YC-${suffix}`;
  const api = () => request(ctx.app);
  const auth = (r: request.Test, token = sale) => r.set('authorization', `Bearer ${token}`);
  beforeAll(async () => {
    ctx = createE2EContext();
    sale = await login(ctx.app, 'SALE-01');
    staff = await login(ctx.app, 'QL-LT');
    const partner = await auth(api().post('/api/v1/partners'))
      .send({ code: partnerCode, name: `Partner ${suffix}` })
      .expect(201);
    partnerId = partner.body.id;
  });
  afterAll(async () => {
    if (ctx) {
      await withTransaction(ctx.database.db, 1, async (trx) => {
        if (tourId) {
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
        }
        if (partnerId) {
          await trx.deleteFrom('tourRequest').where('partnerAgentId', '=', partnerId).execute();
          await trx.deleteFrom('partnerAgent').where('id', '=', partnerId).execute();
        }
      });
      await ctx.database.close();
    }
  });
  it('requires auth and blocks price staff from writing', async () => {
    await api().get('/api/v1/tour-requests').expect(401);
    await auth(api().get('/api/v1/tour-requests'), staff).expect(200);
    await auth(api().post('/api/v1/tour-requests'), staff).send({ partnerAgentId: partnerId }).expect(403);
  });
  it('validates the request and creates it as an uppercase code', async () => {
    await auth(api().post('/api/v1/tour-requests')).send({ partnerAgentId: partnerId }).expect(400);
    await auth(api().post('/api/v1/tour-requests'))
      .send({ partnerAgentId: 0, requestCode, adultCount: 1 })
      .expect(400);
    await auth(api().post('/api/v1/tour-requests'))
      .send({ partnerAgentId: partnerId, requestCode: 'bad code', adultCount: 1 })
      .expect(400);
    const r = await auth(api().post('/api/v1/tour-requests'))
      .send({
        partnerAgentId: partnerId,
        requestCode: requestCode.toLowerCase(),
        startDate: '2027-03-01',
        adultCount: 20,
        childCount: 5,
        requirements: '  Cần khách sạn gần biển  ',
      })
      .expect(201);
    requestId = r.body.id;
    expect(r.body).toMatchObject({
      partnerAgentId: partnerId,
      partnerCode,
      requestCode,
      startDate: '2027-03-01',
      adultCount: 20,
      childCount: 5,
      guestCount: 25,
      requirements: 'Cần khách sạn gần biển',
      tourCount: 0,
      latestTourId: null,
    });
  });
  it('rejects duplicate codes and unknown partners', async () => {
    await auth(api().post('/api/v1/tour-requests'))
      .send({ partnerAgentId: partnerId, requestCode: requestCode.toLowerCase(), adultCount: 1 })
      .expect(409);
    await auth(api().post('/api/v1/tour-requests'))
      .send({ partnerAgentId: 999999, requestCode: `YC-X${suffix}`, adultCount: 1 })
      .expect(422);
  });
  it('lists and searches the same paginated relation', async () => {
    const r = await auth(api().get('/api/v1/tour-requests'))
      .query({ search: suffix, partnerAgentId: partnerId, page: 1, pageSize: 1 })
      .expect(200);
    expect(r.body.meta).toMatchObject({ total: 1, totalPages: 1, page: 1 });
    expect(r.body.data[0].id).toBe(requestId);
    // Tìm theo tên đối tác.
    const byName = await auth(api().get('/api/v1/tour-requests')).query({ search: `Partner ${suffix}` });
    expect(byName.body.data[0].id).toBe(requestId);
  });
  it('patches only the supplied fields', async () => {
    await auth(api().patch(`/api/v1/tour-requests/${requestId}`)).send({}).expect(400);
    await auth(api().patch(`/api/v1/tour-requests/${requestId}`), staff).send({ adultCount: 1 }).expect(403);
    const r = await auth(api().patch(`/api/v1/tour-requests/${requestId}`))
      .send({ childCount: 8 })
      .expect(200);
    expect(r.body).toMatchObject({ adultCount: 20, childCount: 8, guestCount: 28, startDate: '2027-03-01' });
    await auth(api().patch('/api/v1/tour-requests/999999')).send({ childCount: 1 }).expect(404);
  });
  it('creates a tour from the request and records the link', async () => {
    await auth(api().post('/api/v1/tours'))
      .send({ name: `Tour ${suffix}`, durationDays: 1, dayTitles: ['Hà Nội'], tourRequestId: 999999 })
      .expect(422);
    const tour = await auth(api().post('/api/v1/tours'))
      .send({ name: `Tour ${suffix}`, durationDays: 1, dayTitles: ['Hà Nội'], tourRequestId: requestId })
      .expect(201);
    tourId = tour.body.id;
    expect(tour.body.tourRequestId).toBe(requestId);
    const request = await auth(api().get(`/api/v1/tour-requests/${requestId}`)).expect(200);
    expect(request.body).toMatchObject({ tourCount: 1, latestTourId: tourId });
  });
  it('blocks deleting a request that already produced a tour', async () => {
    await auth(api().delete(`/api/v1/tour-requests/${requestId}`)).expect(422);
    expect((await auth(api().get(`/api/v1/tour-requests/${requestId}`)).expect(200)).body.tourCount).toBe(1);
  });
  it('deletes an unused request', async () => {
    const spare = await auth(api().post('/api/v1/tour-requests'))
      .send({ partnerAgentId: partnerId, requestCode: `YC-U${suffix}`, adultCount: 2 })
      .expect(201);
    await auth(api().delete(`/api/v1/tour-requests/${spare.body.id}`)).expect(204);
    await auth(api().get(`/api/v1/tour-requests/${spare.body.id}`)).expect(404);
  });
  it('generates one personal draft with the request itinerary even when Seller retries', async () => {
    const source = await auth(api().post('/api/v1/tour-requests'))
      .send({
        partnerAgentId: partnerId,
        requestCode: `YC-D${suffix}`,
        adultCount: 20,
        startDate: '2026-12-06',
        endDate: '2026-12-10',
        nights: 4,
        extraction: { itinerary: [
          { dayNumber: 1, title: 'Đón khách', meals: ['D'] },
          { dayNumber: 5, title: 'Tiễn khách', meals: ['B'] },
        ] },
      }).expect(201);
    const endpoint = `/api/v1/tours/from-request/${source.body.id}`;
    await auth(api().post(endpoint), staff).expect(403);
    const result = await auth(api().post(endpoint)).expect(200);
    try {
      expect(result.body).toMatchObject({ tourRequestId: source.body.id, durationDays: 5, status: 'DRAFT' });
      expect(result.body.days.map((day: { nights: number }) => day.nights)).toEqual([1, 1, 1, 1, 0]);
      expect(result.body.days[0].items).toContainEqual(expect.objectContaining({
        serviceCategory: 'DINING', meals: ['D'],
      }));
      expect(result.body.days[4]).toMatchObject({ title: 'Tiễn khách', items: [] });
      const retry = await auth(api().post(endpoint)).expect(200);
      expect(retry.body.id).toBe(result.body.id);
      const persisted = await auth(api().get(`/api/v1/tours/${result.body.id}`)).expect(200);
      expect(persisted.body.days).toEqual(result.body.days);
    } finally {
      await auth(api().delete(`/api/v1/tours/${result.body.id}`)).expect(204);
      await auth(api().delete(`/api/v1/tour-requests/${source.body.id}`)).expect(204);
    }
  });
});
