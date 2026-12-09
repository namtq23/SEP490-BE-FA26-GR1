import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { withTransaction } from '../../src/db/transaction.js';
import { addDays, createE2EContext, login, uniqueSuffix, type E2EContext } from './setup.js';

/**
 * UC-Q09: gửi báo giá qua email. E2E tắt SMTP (không gửi email thật) để kiểm tra:
 * xem trước điền sẵn email đối tác; SMTP chưa cấu hình → 422 và rollback (báo giá vẫn Nháp, không ghi lịch sử).
 * Nhánh gửi thành công kiểm ở unit test (mailer giả).
 */
describe('E2E: UC-Q09 email a quotation', () => {
  let ctx: E2EContext;
  const sfx = uniqueSuffix();
  const s: Record<string, number> = {};
  const tokens: Record<string, string> = {};
  const as = (who: 'admin' | 'staff' | 'sale') => (r: request.Test) =>
    r.set('authorization', `Bearer ${tokens[who]}`);
  const api = () => request(ctx.app);
  const start = addDays(60);
  const partnerEmail = `agent-${sfx}@example.com`;

  beforeAll(async () => {
    process.env.SMTP_HOST = '';
    ctx = createE2EContext();
    tokens.admin = await login(ctx.app, 'admin@bbk.local');
    tokens.staff = await login(ctx.app, 'NV-LT');
    tokens.sale = await login(ctx.app, 'SALE-02');

    const seg = await as('admin')(api().post('/api/v1/catalog/market-segments'))
      .send({ code: `EM_${sfx}`, name: `Email ${sfx}`, countries: ['KR'] })
      .expect(201);
    s.segmentId = seg.body.id;
    const vn = await as('staff')(api().get('/api/v1/catalog/countries')).query({ search: 'VN' }).expect(200);
    const countryId = vn.body.data.find((c: { code: string }) => c.code === 'VN').id;
    const sup = await as('staff')(api().post('/api/v1/suppliers'))
      .send({ code: `KSE-${sfx}`, name: `KS email ${sfx}`, serviceCategory: 'ACCOMMODATION', countryId })
      .expect(201);
    const hotel = await as('staff')(api().post(`/api/v1/suppliers/${sup.body.id}/hotels`))
      .send({ name: 'Email Resort', starRating: 4 })
      .expect(201);
    const room = await as('staff')(api().post(`/api/v1/hotels/${hotel.body.id}/room-types`))
      .send({ name: 'Deluxe', maxOccupancy: 2 })
      .expect(201);
    const contract = await as('staff')(api().post('/api/v1/prices/contracts'))
      .send({
        supplierId: sup.body.id,
        contractNumber: `KSE-${sfx}`,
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
          code: `EMP-${sfx}`,
          name: 'Email Travel',
          contactName: 'Anh Lâm',
          email: partnerEmail,
        }))
        .returning('id')
        .executeTakeFirstOrThrow();
      const tour = await trx
        .insertInto('tour')
        .values({ code: `TRE-${sfx}`, name: 'Huế 2N1Đ', durationDays: 2, createdBy: saleId })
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
      .send({ tourItemId: s.tourItemId, servicePriceId: price.body.id, name: 'Email Resort', quantity: 10 })
      .expect(201);
  });

  afterAll(async () => {
    try {
      if (s.segmentId)
        await as('admin')(api().patch(`/api/v1/catalog/market-segments/${s.segmentId}/status`))
          .send({ disabled: true })
          .expect(200);
    } finally {
      await ctx?.database.close();
    }
  });

  it('previews the email with the partner contact pre-filled', async () => {
    const res = await as('sale')(api().get(`/api/v1/quotations/${s.quotationId}/email-preview`))
      .query({ language: 'en' })
      .expect(200);
    expect(res.body).toMatchObject({
      to: partnerEmail,
      contactName: 'Anh Lâm',
      partnerName: 'Email Travel',
      smtpConfigured: false,
    });
    expect(res.body.subject).toContain('Huế 2N1Đ');
    expect(res.body.html).toContain('Dear Anh Lâm — ');
  });

  it('rolls back when SMTP is not configured: still a draft, no history', async () => {
    const res = await as('sale')(api().post(`/api/v1/quotations/${s.quotationId}/emails`))
      .send({ to: partnerEmail, language: 'vi' })
      .expect(422);
    expect(res.body.message ?? JSON.stringify(res.body)).toMatch(/SMTP/);
    const q = await as('sale')(api().get(`/api/v1/quotations/${s.quotationId}`)).expect(200);
    expect(q.body.status).toBe('DRAFT');
    const history = await as('sale')(api().get(`/api/v1/quotations/${s.quotationId}/emails`)).expect(200);
    expect(history.body).toEqual([]);
  });

  it('validates the recipient address', async () => {
    await as('sale')(api().post(`/api/v1/quotations/${s.quotationId}/emails`))
      .send({ to: 'not-an-email' })
      .expect(400);
  });
});
