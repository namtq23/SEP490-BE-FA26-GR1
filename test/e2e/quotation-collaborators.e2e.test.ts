import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { withTransaction } from '../../src/db/transaction.js';
import { addDays, createE2EContext, login, uniqueSuffix, type E2EContext } from './setup.js';

/**
 * Issue #110 + phân quyền báo giá giữa các seller: nháp chỉ người tạo / người được cấp thấy;
 * seller khác không sửa được; người tạo cấp quyền cùng sửa theo mã báo giá.
 */
describe('E2E: quyền báo giá giữa các seller', () => {
  let ctx: E2EContext;
  const sfx = uniqueSuffix();
  const s: Record<string, number> = {};
  const tokens: Record<string, string> = {};
  const as = (who: string) => {
    const auth = (r: request.Test) => r.set('authorization', `Bearer ${tokens[who]}`);
    return {
      get: (path: string) => auth(request(ctx.app).get(`/api/v1${path}`)),
      post: (path: string, body: object = {}) => auth(request(ctx.app).post(`/api/v1${path}`)).send(body),
      patch: (path: string, body: object) => auth(request(ctx.app).patch(`/api/v1${path}`)).send(body),
      put: (path: string, body: object) => auth(request(ctx.app).put(`/api/v1${path}`)).send(body),
      delete: (path: string) => auth(request(ctx.app).delete(`/api/v1${path}`)),
    };
  };

  beforeAll(async () => {
    ctx = createE2EContext();
    tokens.owner = await login(ctx.app, 'SALE-01');
    tokens.other = await login(ctx.app, 'SALE-02');
    s.ownerId = (await as('owner').get('/auth/me').expect(200)).body.id;
    s.otherId = (await as('other').get('/auth/me').expect(200)).body.id;
    await withTransaction(ctx.database.db, s.ownerId!, async (trx) => {
      const partner = await trx
        .insertInto('partnerAgent')
        .values((eb) => ({
          ownerUserId: eb.selectFrom('appUser').select('id').where('employeeCode', '=', 'SALE-01'),
          code: `PA-C-${sfx}`,
          name: 'Collab Travel',
          country: 'Taiwan',
        }))
        .returning('id')
        .executeTakeFirstOrThrow();
      const tour = await trx
        .insertInto('tour')
        .values({ code: `T-C-${sfx}`, name: 'Hạ Long 2N1Đ', durationDays: 2, createdBy: s.ownerId! })
        .returning('id')
        .executeTakeFirstOrThrow();
      const segment = await trx.selectFrom('marketSegment').select('id').executeTakeFirstOrThrow();
      Object.assign(s, { partnerId: partner.id, tourId: tour.id, segmentId: segment.id });
    });
    const q = await as('owner')
      .post('/quotations', {
        tourId: s.tourId,
        partnerAgentId: s.partnerId,
        marketSegmentId: s.segmentId,
        startDate: addDays(40),
        endDate: addDays(41),
        payingGuestCount: 10,
        currencyCode: 'USD',
        exchangeRateBaseCurrency: 'VND',
        exchangeRate: 26000,
        markupPercent: 15,
        validUntil: addDays(30),
      })
      .expect(201);
    s.quotationId = q.body.id;
  });

  afterAll(async () => {
    await ctx?.database.close();
  });

  it('seller khác không thấy báo giá nháp: không có trong danh sách, chi tiết và endpoint con 404', async () => {
    const list = await as('other').get('/quotations').query({ pageSize: 100, search: `BG-` }).expect(200);
    expect(list.body.data.some((q: { id: number }) => q.id === s.quotationId)).toBe(false);
    await as('other').get(`/quotations/${s.quotationId}`).expect(404);
    await as('other').get(`/quotations/${s.quotationId}/pricing`).expect(404);
    await as('other').get(`/quotations/${s.quotationId}/snapshot`).expect(404);
    await as('other').patch(`/quotations/${s.quotationId}`, { payingGuestCount: 12 }).expect(404);
    await as('owner').get(`/quotations/${s.quotationId}`).expect(200);
  });

  it('chỉ người tạo được cấp quyền; người được cấp thấy và sửa được, nhưng không xoá', async () => {
    await as('other').put(`/quotations/${s.quotationId}/collaborators`, { userIds: [s.otherId] }).expect(404);
    const candidates = await as('owner').get('/quotation-collaborator-candidates').expect(200);
    expect(candidates.body.some((u: { userId: number }) => u.userId === s.otherId)).toBe(true);
    expect(candidates.body.some((u: { userId: number }) => u.userId === s.ownerId)).toBe(false);

    const granted = await as('owner')
      .put(`/quotations/${s.quotationId}/collaborators`, { userIds: [s.otherId] })
      .expect(200);
    expect(granted.body).toEqual([expect.objectContaining({ userId: s.otherId })]);

    await as('other').get(`/quotations/${s.quotationId}`).expect(200);
    const mine = await as('other').get('/quotations').query({ access: 'mine', pageSize: 100 }).expect(200);
    expect(mine.body.data.some((q: { id: number }) => q.id === s.quotationId)).toBe(true);
    const edited = await as('other').patch(`/quotations/${s.quotationId}`, { payingGuestCount: 12 }).expect(200);
    expect(edited.body.payingGuestCount).toBe(12);
    // Người được cấp không cấp quyền tiếp và không xoá nháp.
    await as('other').put(`/quotations/${s.quotationId}/collaborators`, { userIds: [] }).expect(403);
    await as('other').delete(`/quotations/${s.quotationId}`).expect(403);
  });

  it('thu hồi quyền: người kia lại không thấy nháp', async () => {
    await as('owner').put(`/quotations/${s.quotationId}/collaborators`, { userIds: [] }).expect(200);
    await as('other').get(`/quotations/${s.quotationId}`).expect(404);
    await as('owner').delete(`/quotations/${s.quotationId}`).expect(204);
  });
});
