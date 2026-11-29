import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { withTransaction } from '../../src/db/transaction.js';
import { addDays, createE2EContext, login, uniqueSuffix, type E2EContext } from './setup.js';

/**
 * Duyệt báo giá tùy chọn (specs/gui-bao-gia-truc-tiep): Quản trị bớt quyền `quotation.send_direct`
 * của SALE-02 → phải gửi duyệt, Trưởng BP Thị trường (TBPS-01) duyệt / trả về; Tổng quản (TQ-01) và Quản lý (QL-LT) không duyệt được, sửa bản đã duyệt thì mất duyệt.
 */
describe('E2E: optional quotation approval', () => {
  let ctx: E2EContext;
  const sfx = uniqueSuffix();
  const s: Record<string, number> = {};
  const tokens: Record<string, string> = {};
  let saleOverrides: { code: string; effect: string }[] = [];
  const as = (who: 'admin' | 'staff' | 'sale' | 'manager' | 'director' | 'salesHead') => (r: request.Test) =>
    r.set('authorization', `Bearer ${tokens[who]}`);
  const api = () => request(ctx.app);
  const start = addDays(60);
  const q = () => `/api/v1/quotations/${s.quotationId}`;
  const approvalStatus = async () =>
    (await as('sale')(api().get(q())).expect(200)).body.approvalStatus as string;

  beforeAll(async () => {
    process.env.SMTP_HOST = '';
    ctx = createE2EContext();
    tokens.admin = await login(ctx.app, 'admin@bbk.local');
    tokens.staff = await login(ctx.app, 'NV-LT');
    tokens.sale = await login(ctx.app, 'SALE-02');
    tokens.manager = await login(ctx.app, 'QL-LT');
    tokens.director = await login(ctx.app, 'TQ-01');
    tokens.salesHead = await login(ctx.app, 'TBPS-01');

    const seg = await as('admin')(api().post('/api/v1/catalog/market-segments'))
      .send({ code: `AP_${sfx}`, name: `Approval ${sfx}`, countries: ['KR'] })
      .expect(201);
    s.segmentId = seg.body.id;
    const vn = await as('staff')(api().get('/api/v1/catalog/countries')).query({ search: 'VN' }).expect(200);
    const countryId = vn.body.data.find((c: { code: string }) => c.code === 'VN').id;
    const sup = await as('staff')(api().post('/api/v1/suppliers'))
      .send({ code: `KSA-${sfx}`, name: `KS duyệt ${sfx}`, serviceCategory: 'ACCOMMODATION', countryId })
      .expect(201);
    const hotel = await as('staff')(api().post(`/api/v1/suppliers/${sup.body.id}/hotels`))
      .send({ name: 'Approval Resort', starRating: 4 })
      .expect(201);
    const room = await as('staff')(api().post(`/api/v1/hotels/${hotel.body.id}/room-types`))
      .send({ name: 'Deluxe', maxOccupancy: 2 })
      .expect(201);
    const contract = await as('staff')(api().post('/api/v1/prices/contracts'))
      .send({
        supplierId: sup.body.id,
        contractNumber: `KSA-${sfx}`,
        validFrom: addDays(-10),
        validTo: addDays(400),
      })
      .expect(201);
    const price = await as('staff')(api().post('/api/v1/prices/service-prices'))
      .send({
        priceContractId: contract.body.id,
        marketSegmentId: s.segmentId,
        roomTypeId: room.body.id,
        unitPrice: 100,
        currencyCode: 'USD',
        pricingUnit: 'ROOM',
        validFrom: addDays(30),
        validTo: addDays(150),
      })
      .expect(201);

    const saleId = (await as('sale')(api().get('/api/v1/auth/me')).expect(200)).body.id;
    await withTransaction(ctx.database.db, saleId, async (trx) => {
      const partner = await trx
        .insertInto('partnerAgent')
        .values((eb) => ({
          ownerUserId: eb.selectFrom('appUser').select('id').where('employeeCode', '=', 'SALE-02'),
          code: `APP-${sfx}`,
          name: 'Approval Travel',
          contactName: 'Anh Lâm',
          email: `agent-ap-${sfx}@example.com`,
        }))
        .returning('id')
        .executeTakeFirstOrThrow();
      const tour = await trx
        .insertInto('tour')
        .values({ code: `TRA-${sfx}`, name: 'Huế 2N1Đ', durationDays: 2, createdBy: saleId })
        .returning('id')
        .executeTakeFirstOrThrow();
      const day = await trx
        .insertInto('tourDay')
        .values({ tourId: tour.id, dayNumber: 1, title: 'Nhận phòng' })
        .returning('id')
        .executeTakeFirstOrThrow();
      const item = await trx
        .insertInto('tourItem')
        .values({
          tourDayId: day.id,
          itemOrder: 1,
          description: 'Khách sạn 1 đêm',
          serviceCategory: 'ACCOMMODATION',
          roomTypeId: room.body.id,
          quantity: 10,
          unit: 'ROOM',
        })
        .returning('id')
        .executeTakeFirstOrThrow();
      Object.assign(s, { partnerId: partner.id, tourId: tour.id, tourItemId: item.id });
    });

    const q = await as('sale')(api().post('/api/v1/quotations'))
      .send({
        tourId: s.tourId,
        partnerAgentId: s.partnerId,
        marketSegmentId: s.segmentId,
        startDate: start,
        endDate: addDays(61),
        payingGuestCount: 20,
        currencyCode: 'USD',
        exchangeRateBaseCurrency: 'VND',
        exchangeRate: 25000,
        markupPercent: 12,
        validUntil: addDays(45),
      })
      .expect(201);
    s.quotationId = q.body.id;
    await as('sale')(api().post(`/api/v1/quotations/${s.quotationId}/items`))
      .send({
        tourItemId: s.tourItemId,
        servicePriceId: price.body.id,
        name: 'Approval Resort',
        quantity: 10,
      })
      .expect(201);

    const perms = await as('admin')(api().get(`/api/v1/users/${saleId}/permissions`)).expect(200);
    s.saleId = saleId;
    saleOverrides = perms.body.overrides.map((o: { code: string; effect: string }) => ({
      code: o.code,
      effect: o.effect,
    }));
  });

  afterAll(async () => {
    try {
      if (s.saleId)
        await as('admin')(api().put(`/api/v1/users/${s.saleId}/permissions`))
          .send({ overrides: saleOverrides })
          .expect(200);
      if (s.segmentId)
        await as('admin')(api().patch(`/api/v1/catalog/market-segments/${s.segmentId}/status`))
          .send({ disabled: true })
          .expect(200);
    } finally {
      await ctx?.database.close();
    }
  });

  it('a seller has send_direct by default and the send-check has no approval blocker', async () => {
    const me = await as('sale')(api().get('/api/v1/auth/me')).expect(200);
    expect(me.body.permissions).toContain('quotation.send_direct');
    const check = await as('sale')(api().get(`${q()}/send-check`)).expect(200);
    expect(check.body.blockers.map((b: { code: string }) => b.code)).not.toContain('APPROVAL_REQUIRED');
    expect(await approvalStatus()).toBe('NONE');
  });

  it('revoking send_direct takes effect immediately: sending is blocked', async () => {
    await as('admin')(api().put(`/api/v1/users/${s.saleId}/permissions`))
      .send({ overrides: [...saleOverrides, { code: 'quotation.send_direct', effect: 'REVOKE' }] })
      .expect(200);
    const check = await as('sale')(api().get(`${q()}/send-check`)).expect(200);
    expect(check.body.canSend).toBe(false);
    expect(check.body.blockers.map((b: { code: string }) => b.code)).toContain('APPROVAL_REQUIRED');
    const res = await as('sale')(api().post(`${q()}/send`)).expect(422);
    expect(JSON.stringify(res.body)).toMatch(/Trưởng BP Thị trường duyệt/);
  });

  it('submit → locked while pending → Trưởng BP Sale approves (not Tổng quản / Quản lý) → editing drops the approval', async () => {
    await as('salesHead')(api().post(`${q()}/approval/approve`))
      .send({})
      .expect(404); // nháp chưa gửi duyệt là của riêng sale: Trưởng BP Sale không thấy
    await as('sale')(api().post(`${q()}/approval/submit`)).expect(200);
    expect(await approvalStatus()).toBe('PENDING');
    await as('sale')(api().patch(q()))
      .send({ validUntil: addDays(44) })
      .expect(422);

    await as('sale')(api().post(`${q()}/approval/approve`))
      .send({})
      .expect(403); // Sale không có quyền duyệt
    await as('manager')(api().post(`${q()}/approval/approve`))
      .send({})
      .expect(403); // Quản lý không duyệt báo giá
    await as('director')(api().post(`${q()}/approval/approve`))
      .send({})
      .expect(403); // Tổng quản không duyệt nữa (0055)
    const queue = await as('salesHead')(api().get('/api/v1/quotations'))
      .query({ approvalStatus: 'PENDING', pageSize: 100 })
      .expect(200);
    expect(queue.body.data.map((x: { id: number }) => x.id)).toContain(s.quotationId);
    await as('salesHead')(api().post(`${q()}/approval/approve`))
      .send({ comment: 'OK' })
      .expect(200);
    expect(await approvalStatus()).toBe('APPROVED');

    await as('sale')(api().patch(q()))
      .send({ validUntil: addDays(44) })
      .expect(200);
    expect(await approvalStatus()).toBe('NONE');
    const history = await as('sale')(api().get(`${q()}/approval`)).expect(200);
    expect(history.body.map((e: { action: string }) => e.action)).toEqual(['RESET', 'APPROVE', 'SUBMIT']);
  });

  it('reject needs a reason, the seller resubmits, then sends the approved quotation', async () => {
    await as('sale')(api().post(`${q()}/approval/submit`)).expect(200);
    await as('salesHead')(api().post(`${q()}/approval/reject`))
      .send({ comment: '' })
      .expect(400);
    await as('salesHead')(api().post(`${q()}/approval/reject`))
      .send({ comment: 'Tăng markup' })
      .expect(200);
    expect(await approvalStatus()).toBe('REJECTED');
    await as('sale')(api().post(`${q()}/send`)).expect(422);

    await as('sale')(api().post(`${q()}/approval/submit`)).expect(200);
    await as('salesHead')(api().post(`${q()}/approval/approve`))
      .send({})
      .expect(200);
    const sent = await as('sale')(api().post(`${q()}/send`)).expect(200);
    expect(sent.body).toMatchObject({ status: 'SENT', approvalStatus: 'APPROVED' });

    const notes = await as('sale')(api().get('/api/v1/notifications')).query({ pageSize: 50 }).expect(200);
    const kinds = notes.body.data.map((n: { kind: string }) => n.kind);
    expect(kinds).toEqual(expect.arrayContaining(['quotation_approved', 'quotation_rejected']));
  });

  it('duplicating the sent quotation gives a fresh v1 draft with the same lines and no approval', async () => {
    const source = (await as('sale')(api().get(q())).expect(200)).body;
    const copy = await as('sale')(api().post(`${q()}/duplicate`)).expect(201);
    expect(copy.body).toMatchObject({
      status: 'DRAFT',
      versionNumber: 1,
      approvalStatus: 'NONE',
      sentAt: null,
      partnerAgentId: source.partnerAgentId,
      totalAmount: source.totalAmount,
    });
    expect(copy.body.quotationNumber).not.toBe(source.quotationNumber);
    expect(copy.body.tourId).not.toBe(source.tourId); // lịch trình riêng, sửa không ảnh hưởng bản gốc
    expect(copy.body.items.map((i: { name: string }) => i.name)).toEqual(
      source.items.map((i: { name: string }) => i.name),
    );
    await as('director')(api().post(`${q()}/duplicate`)).expect(403);
  });
});
