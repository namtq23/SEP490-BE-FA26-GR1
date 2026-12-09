import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { withTransaction } from '../../src/db/transaction.js';
import { addDays, createE2EContext, login, uniqueSuffix, type E2EContext } from './setup.js';

/**
 * Tuỳ chọn "FOC NCC giảm giá bán" của báo giá (migration 0042): ô giá FOC 15+1, 16 phòng → NCC tặng 1.
 * Tắt (mặc định): vốn 15 phòng, bán 16. Bật: bán 15. Đổi SL thì engine tính lại; tắt thì bán = SL.
 * Phân khúc riêng của test nên không ảnh hưởng báo giá khác.
 */
describe('E2E: quotation supplierFocToCustomer', () => {
  let ctx: E2EContext;
  const sfx = uniqueSuffix();
  const s: Record<string, number> = {};
  const tokens: Record<string, string> = {};
  const as = (who: string) => (r: request.Test) => r.set('authorization', `Bearer ${tokens[who]}`);
  const api = () => request(ctx.app);
  const start = addDays(60);
  type Line = { id: number } & Record<string, unknown>;
  const lineOf = (body: { items: Line[] }, id = s.itemId) => body.items.find((i) => i.id === id)!;

  beforeAll(async () => {
    ctx = createE2EContext();
    for (const [key, id] of [
      ['admin', 'admin@bbk.local'],
      ['staff', 'NV-LT'],
      ['sale', 'SALE-02'],
    ] as const)
      tokens[key] = await login(ctx.app, id);
    s.saleId = (await as('sale')(api().get('/api/v1/auth/me')).expect(200)).body.id;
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

  it('sets up a hotel price with supplier FOC 15+1 and a quotation (option off by default)', async () => {
    const seg = await as('admin')(api().post('/api/v1/catalog/market-segments'))
      .send({ code: `FOC_${sfx}`, name: `FOC NCC ${sfx}`, countries: ['KR'] })
      .expect(201);
    s.segmentId = seg.body.id;
    const vn = await as('staff')(api().get('/api/v1/catalog/countries')).query({ search: 'VN' }).expect(200);
    const countryId = vn.body.data.find((c: { code: string }) => c.code === 'VN').id;
    const sup = await as('staff')(api().post('/api/v1/suppliers'))
      .send({ code: `KSF-${sfx}`, name: `KS FOC ${sfx}`, serviceCategory: 'ACCOMMODATION', countryId })
      .expect(201);
    const hotel = await as('staff')(api().post(`/api/v1/suppliers/${sup.body.id}/hotels`))
      .send({ name: 'FOC Resort', starRating: 4 })
      .expect(201);
    const room = await as('staff')(api().post(`/api/v1/hotels/${hotel.body.id}/room-types`))
      .send({ name: 'Deluxe', maxOccupancy: 2, bedType: 'Twin' })
      .expect(201);
    const contract = await as('staff')(api().post('/api/v1/prices/contracts'))
      .send({
        supplierId: sup.body.id,
        contractNumber: `KSF-${sfx}-2026-01`,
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
        focPaidQuantity: 15,
        focFreeQuantity: 1,
        currencyCode: 'USD',
        pricingUnit: 'ROOM',
        validFrom: addDays(30),
        validTo: addDays(150),
      })
      .expect(201);
    s.priceId = price.body.id;
    await withTransaction(ctx.database.db, s.saleId!, async (trx) => {
      const partner = await trx
        .insertInto('partnerAgent')
        .values((eb) => ({
          ownerUserId: eb.selectFrom('appUser').select('id').where('employeeCode', '=', 'SALE-02'),
          code: `PAF-${sfx}`,
          name: 'FOC Travel',
          country: 'Korea',
        }))
        .returning('id')
        .executeTakeFirstOrThrow();
      const tour = await trx
        .insertInto('tour')
        .values({ code: `TF-${sfx}`, name: 'FOC NCC 2N1Đ', durationDays: 2, createdBy: s.saleId! })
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
          quantity: 16,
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
        payingGuestCount: 30,
        focGuestCount: 2,
        currencyCode: 'USD',
        exchangeRateBaseCurrency: 'VND',
        exchangeRate: 25000,
        markupPercent: 10,
        validUntil: addDays(30),
      })
      .expect(201);
    s.quotationId = q.body.id;
    expect(q.body.supplierFocToCustomer).toBe(false);
    const res = await as('sale')(api().post(`/api/v1/quotations/${s.quotationId}/items`))
      .send({ tourItemId: s.tourItemId, servicePriceId: s.priceId, name: 'FOC Resort', quantity: 16 })
      .expect(201);
    s.itemId = res.body.items[0].id;
    // Tắt: NCC tặng 1 → vốn 15 × 100; bán đủ 16 × 110.
    expect(lineOf(res.body)).toMatchObject({
      supplierFocQuantity: 1,
      costQuantity: 15,
      saleQuantity: 16,
      unitPrice: 110,
      costTotalAmount: 1500,
      totalAmount: 1760,
    });
  });

  it('turning the option on moves the supplier FOC benefit to the customer', async () => {
    const res = await as('sale')(api().patch(`/api/v1/quotations/${s.quotationId}`))
      .send({ supplierFocToCustomer: true })
      .expect(200);
    expect(res.body.supplierFocToCustomer).toBe(true);
    expect(lineOf(res.body)).toMatchObject({
      supplierFocQuantity: 1,
      costQuantity: 15,
      saleQuantity: 15,
      unitPrice: 110,
      costTotalAmount: 1500,
      totalAmount: 1650,
    });
    expect(res.body.totalAmount).toBe(1650);
  });

  it('recomputes the sale quantity when the line quantity changes while on', async () => {
    const res = await as('sale')(api().patch(`/api/v1/quotations/${s.quotationId}/items/${s.itemId}`))
      .send({ quantity: 32 })
      .expect(200);
    // 32 phòng → FOC 15+1 tặng 2 → vốn 30, bán 30.
    expect(lineOf(res.body)).toMatchObject({ supplierFocQuantity: 2, costQuantity: 30, saleQuantity: 30 });
  });

  it('a new version copies the option', async () => {
    const v = await as('sale')(api().post(`/api/v1/quotations/${s.quotationId}/versions`))
      .send({ reason: 'Kiểm tra FOC NCC' })
      .expect(201);
    expect(v.body.supplierFocToCustomer).toBe(true);
    const line = v.body.items.find((i: Line) => i.name === 'FOC Resort');
    expect(line).toMatchObject({ saleQuantity: 30 });
  });

  it('turning the option off restores sale quantity = quantity', async () => {
    const res = await as('sale')(api().patch(`/api/v1/quotations/${s.quotationId}`))
      .send({ supplierFocToCustomer: false })
      .expect(200);
    expect(res.body.supplierFocToCustomer).toBe(false);
    expect(lineOf(res.body)).toMatchObject({
      supplierFocQuantity: 2,
      costQuantity: 30,
      saleQuantity: 32,
      totalAmount: 3520,
    });
  });
});
