import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { withTransaction } from '../../src/db/transaction.js';
import { addDays, createE2EContext, login, uniqueSuffix, type E2EContext } from './setup.js';

/**
 * E1-06 / UC-Q05 theo kỳ vọng BBK chốt 26/11/2026: phụ thu phòng đơn = Σ phụ thu/đêm × số đêm của
 * từng dòng lưu trú → một khoản USD cố định cho một khách ở riêng suốt hành trình, hiện thành dòng
 * riêng; KHÔNG cộng vào tổng báo giá, giá tour trọn gói vẫn chia theo khách trả tiền.
 * Ví dụ file kiểm thử: 2 đêm × 20 + 1 đêm × 50 + 1 đêm × 25 = 115 USD.
 */
describe('E2E: single-room supplement across hotel legs (E1-06)', () => {
  let ctx: E2EContext;
  const sfx = uniqueSuffix();
  const s: Record<string, number> = {};
  const tokens: Record<string, string> = {};
  const as = (who: string) => (r: request.Test) => r.set('authorization', `Bearer ${tokens[who]}`);
  const api = () => request(ctx.app);
  const start = addDays(60);
  const legs = [
    { supplement: 20, nights: 2, day: 1 },
    { supplement: 50, nights: 1, day: 3 },
    { supplement: 25, nights: 1, day: 4 },
  ];
  const pricing = () =>
    as('sale')(api().get(`/api/v1/quotations/${s.quotationId}/pricing`))
      .expect(200)
      .then((r) => r.body);
  const detail = () =>
    as('sale')(api().get(`/api/v1/quotations/${s.quotationId}`))
      .expect(200)
      .then((r) => r.body);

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

  it('sets up three hotels with single supplements 20 / 50 / 25 and a 5-day quotation', async () => {
    const seg = await as('admin')(api().post('/api/v1/catalog/market-segments'))
      .send({ code: `SGL_${sfx}`, name: `Phòng đơn ${sfx}`, countries: ['KR'] })
      .expect(201);
    s.segmentId = seg.body.id;
    const vn = await as('staff')(api().get('/api/v1/catalog/countries')).query({ search: 'VN' }).expect(200);
    const countryId = vn.body.data.find((c: { code: string }) => c.code === 'VN').id;
    const rooms: { roomTypeId: number; priceId: number }[] = [];
    for (const [i, leg] of legs.entries()) {
      const sup = await as('staff')(api().post('/api/v1/suppliers'))
        .send({ code: `KSS${i}-${sfx}`, name: `KS đơn ${i} ${sfx}`, serviceCategory: 'ACCOMMODATION', countryId })
        .expect(201);
      const hotel = await as('staff')(api().post(`/api/v1/suppliers/${sup.body.id}/hotels`))
        .send({ name: `Single Hotel ${i}`, starRating: 4 })
        .expect(201);
      const room = await as('staff')(api().post(`/api/v1/hotels/${hotel.body.id}/room-types`))
        .send({ name: 'Deluxe', maxOccupancy: 2, bedType: 'Twin' })
        .expect(201);
      const contract = await as('staff')(api().post('/api/v1/prices/contracts'))
        .send({
          supplierId: sup.body.id,
          contractNumber: `KSS${i}-${sfx}-2026`,
          validFrom: addDays(-10),
          validTo: addDays(400),
        })
        .expect(201);
      const price = await as('staff')(api().post('/api/v1/prices/service-prices'))
        .send({
          priceContractId: contract.body.id,
          marketSegmentId: s.segmentId,
          roomTypeId: room.body.id,
          unitPrice: 80,
          singleSupplement: leg.supplement,
          currencyCode: 'USD',
          pricingUnit: 'ROOM',
          validFrom: addDays(30),
          validTo: addDays(150),
        })
        .expect(201);
      rooms.push({ roomTypeId: room.body.id, priceId: price.body.id });
    }
    await withTransaction(ctx.database.db, s.saleId!, async (trx) => {
      const partner = await trx
        .insertInto('partnerAgent')
        .values({ code: `PAS-${sfx}`, name: 'Single Travel', country: 'Korea' })
        .returning('id')
        .executeTakeFirstOrThrow();
      const tour = await trx
        .insertInto('tour')
        .values({ code: `TS-${sfx}`, name: 'Phòng đơn 5N4Đ', durationDays: 5, createdBy: s.saleId! })
        .returning('id')
        .executeTakeFirstOrThrow();
      s.partnerId = partner.id;
      s.tourId = tour.id;
      for (const [i, leg] of legs.entries()) {
        const day = await trx
          .insertInto('tourDay')
          .values({ tourId: tour.id, dayNumber: leg.day, title: `Chặng ${i + 1}` })
          .returning('id')
          .executeTakeFirstOrThrow();
        const item = await trx
          .insertInto('tourItem')
          .values({
            tourDayId: day.id,
            itemOrder: 1,
            description: `Khách sạn chặng ${i + 1}`,
            serviceCategory: 'ACCOMMODATION',
            roomTypeId: rooms[i]!.roomTypeId,
            quantity: 11,
            unit: 'ROOM',
          })
          .returning('id')
          .executeTakeFirstOrThrow();
        s[`tourItem${i}`] = item.id;
      }
    });
    const q = await as('sale')(api().post('/api/v1/quotations'))
      .send({
        tourId: s.tourId,
        partnerAgentId: s.partnerId,
        marketSegmentId: s.segmentId,
        startDate: start,
        endDate: addDays(64),
        payingGuestCount: 20,
        focGuestCount: 1,
        currencyCode: 'USD',
        exchangeRateBaseCurrency: 'VND',
        exchangeRate: 26000,
        markupPercent: 0,
        validUntil: addDays(30),
      })
      .expect(201);
    s.quotationId = q.body.id;
    for (const [i, leg] of legs.entries())
      await as('sale')(api().post(`/api/v1/quotations/${s.quotationId}/items`))
        .send({
          tourItemId: s[`tourItem${i}`],
          servicePriceId: rooms[i]!.priceId,
          name: `Single Hotel ${i}`,
          quantity: 11,
          occurrenceCount: leg.nights,
        })
        .expect(201);
  });

  it('sums supplement × nights of every hotel line into one fixed amount per single traveller', async () => {
    // 2 × 20 + 1 × 50 + 1 × 25 = 115 (markup 0).
    expect((await pricing()).singleSupplement).toMatchObject({ auto: 115, manual: null, effective: 115 });
  });

  it('keeps the supplement out of the package total and price per paying guest', async () => {
    const d = await detail();
    // 11 phòng × 80 × (2 + 1 + 1) đêm = 3520; chia 20 khách trả tiền (FOC không chia) = 176.
    expect(d.totalAmount).toBe(3520);
    expect(d.pricePerPerson).toBe(176);
    const p = await pricing();
    expect(p.totals.totalAmount).toBe(3520);
  });

  it('follows the common markup and survives a manual override then "back to auto" after reload', async () => {
    await as('sale')(api().patch(`/api/v1/quotations/${s.quotationId}`))
      .send({ markupPercent: 15 })
      .expect(200);
    // 115 × 1,15 = 132,25; tổng gói tăng theo markup, phụ thu vẫn không cộng vào tổng.
    expect((await pricing()).singleSupplement).toMatchObject({ auto: 132.25, effective: 132.25 });
    expect((await detail()).totalAmount).toBe(4048);
    await as('sale')(api().patch(`/api/v1/quotations/${s.quotationId}`))
      .send({ singleRoomSupplement: 35 })
      .expect(200);
    expect((await detail()).singleRoomSupplement).toBe(35);
    expect((await pricing()).singleSupplement).toMatchObject({ manual: 35, effective: 35, source: 'MANUAL' });
    expect((await detail()).totalAmount).toBe(4048);
    await as('sale')(api().patch(`/api/v1/quotations/${s.quotationId}`))
      .send({ singleRoomSupplement: null })
      .expect(200);
    expect((await pricing()).singleSupplement).toMatchObject({
      manual: null,
      effective: 132.25,
      source: 'AUTO',
    });
  });
});
