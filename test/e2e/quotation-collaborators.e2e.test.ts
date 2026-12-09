import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { withTransaction } from '../../src/db/transaction.js';
import { addDays, createE2EContext, login, uniqueSuffix, type E2EContext } from './setup.js';

/**
 * Phân quyền báo giá giữa các seller (specs/truong-bp-sale, chốt 29/11/2026): quyền đi theo SALE PHỤ TRÁCH
 * MÃ KHÁCH; sale khác không thấy báo giá của nhau ở bất kỳ trạng thái nào; đã bỏ chia sẻ (issue #110 cũ).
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
    tokens.head = await login(ctx.app, 'TBPS-01');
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

  it('đã bỏ chia sẻ: cấp quyền cùng sửa cho sale khác → 422, sale kia vẫn không thấy', async () => {
    await as('other')
      .put(`/quotations/${s.quotationId}/collaborators`, { userIds: [s.otherId] })
      .expect(404);
    await as('owner')
      .put(`/quotations/${s.quotationId}/collaborators`, { userIds: [s.otherId] })
      .expect(422);
    await as('other').get(`/quotations/${s.quotationId}`).expect(404);
    const mine = await as('other').get('/quotations').query({ access: 'mine', pageSize: 100 }).expect(200);
    expect(mine.body.data.some((q: { id: number }) => q.id === s.quotationId)).toBe(false);
  });

  it('chuyển mã khách: sale mới thấy và sửa báo giá của sale cũ, sale cũ mất quyền; created_by giữ nguyên', async () => {
    const owner = (userId: number) =>
      request(ctx.app)
        .put(`/api/v1/partners/${s.partnerId}/owner`)
        .set('authorization', `Bearer ${tokens.head}`)
        .send({ userId, reason: 'Kiểm thử chuyển giao' });
    await owner(s.otherId!).expect(200);
    const edited = await as('other')
      .patch(`/quotations/${s.quotationId}`, { payingGuestCount: 12 })
      .expect(200);
    expect(edited.body.payingGuestCount).toBe(12);
    expect(edited.body.createdBy).toBe(s.ownerId);
    const mine = await as('other').get('/quotations').query({ access: 'mine', pageSize: 100 }).expect(200);
    expect(mine.body.data.some((q: { id: number }) => q.id === s.quotationId)).toBe(true);
    await as('owner').get(`/quotations/${s.quotationId}`).expect(404);
    await as('owner').patch(`/quotations/${s.quotationId}`, { payingGuestCount: 13 }).expect(404);
    await owner(s.ownerId!).expect(200);
    await as('owner').get(`/quotations/${s.quotationId}`).expect(200);
  });

  it('bản đã gửi / đã chốt của mã khách sale khác phụ trách cũng không thấy', async () => {
    // Dùng báo giá SENT/CONFIRMED do test khác tạo (mã khách của SALE-01 hoặc SALE-02, tuỳ thứ tự chạy file).
    // Chưa có thì bỏ qua trạng thái đó, để test không phụ thuộc thứ tự chạy.
    for (const status of ['SENT', 'CONFIRMED'] as const) {
      const other = await ctx.database.db
        .selectFrom('quotation as q')
        .innerJoin('partnerAgent as p', 'p.id', 'q.partnerAgentId')
        .select(['q.id', 'p.ownerUserId'])
        .where('q.status', '=', status)
        .where('q.deletedAt', 'is', null)
        .where('p.ownerUserId', 'in', [s.ownerId!, s.otherId!])
        .executeTakeFirst();
      if (!other) continue;
      const [owner, stranger] =
        other.ownerUserId === s.ownerId ? (['owner', 'other'] as const) : (['other', 'owner'] as const);
      await as(stranger).get(`/quotations/${other.id}`).expect(404);
      await as(owner).get(`/quotations/${other.id}`).expect(200);
      const list = await as(stranger).get('/quotations').query({ status, pageSize: 100 }).expect(200);
      expect(list.body.data.some((q: { id: number }) => q.id === other.id)).toBe(false);
    }
  });

  it('sale phụ trách xoá được nháp', async () => {
    await as('owner').delete(`/quotations/${s.quotationId}`).expect(204);
  });
});
