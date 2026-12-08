import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { withTransaction } from '../../src/db/transaction.js';
import { addDays, createE2EContext, login, uniqueSuffix, type E2EContext } from './setup.js';

/**
 * E1-06 / Q05 (quyết định 26/11/2026): phụ thu phòng đơn theo TỪNG DÒNG LƯU TRÚ (migration 0048, nhập tay 0049).
 * Sale nhập số phòng đơn trên dòng khách sạn; phụ thu dòng = số phòng đơn × số đêm × NET/đêm × (1 + markup
 * chung). Phụ thu cộng vào tổng báo giá; giá/khách = tổng ÷ khách trả tiền (không chia FOC).
 */
describe('E2E: per-line single-room supplement added to the total (E1-06)', () => {
  let ctx: E2EContext;
  const sfx = uniqueSuffix();
  const s: Record<string, number> = {};
  const tokens: Record<string, string> = {};
  const as = (who: string) => (r: request.Test) => r.set('authorization', `Bearer ${tokens[who]}`);
  const api = () => request(ctx.app);
  const start = addDays(60);
  // Chặng: phụ thu NET/đêm, số đêm, ngày, số phòng đơn nhập trên dòng.
  const legs = [
    { supplement: 20, nights: 2, day: 1, singles: 2 },
    { supplement: 50, nights: 1, day: 3, singles: 1 },
    { supplement: 25, nights: 1, day: 4, singles: 2 },
  ];
  const itemIds: number[] = [];
  type Line = { id: number } & Record<string, unknown>;
  const detail = () =>
    as('sale')(api().get(`/api/v1/quotations/${s.quotationId}`))
      .expect(200)
      .then((r) => r.body);
  const pricing = () =>
    as('sale')(api().get(`/api/v1/quotations/${s.quotationId}/pricing`))
      .expect(200)
      .then((r) => r.body);
  const line = (body: { items: Line[] }, i: number) => body.items.find((x) => x.id === itemIds[i])!;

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

  it('sets up three hotel legs (single supplement 20 / 50 / 25) and enters single rooms per line', async () => {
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
        .values((eb) => ({
          ownerUserId: eb.selectFrom('appUser').select('id').where('employeeCode', '=', 'SALE-02'),
          code: `PAS-${sfx}`,
          name: 'Single Travel',
          country: 'Korea',
        }))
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
    for (const [i, leg] of legs.entries()) {
      const res = await as('sale')(api().post(`/api/v1/quotations/${s.quotationId}/items`))
        .send({
          tourItemId: s[`tourItem${i}`],
          servicePriceId: rooms[i]!.priceId,
          name: `Single Hotel ${i}`,
          quantity: 11,
          occurrenceCount: leg.nights,
          singleRoomCount: leg.singles,
        })
        .expect(201);
      itemIds.push(res.body.items.at(-1).id);
    }
  });

  it('computes the supplement on each hotel line from its own price and nights', async () => {
    const d = await detail();
    // markup 0: 2 × 2 × 20 = 80; 1 × 1 × 50 = 50; 2 × 1 × 25 = 50.
    expect(line(d, 0)).toMatchObject({
      singleRoomCount: 2,
      singleSupplementCost: 20,
      singleSupplementPrice: 20,
      singleSupplementTotal: 80,
    });
    expect(line(d, 1)).toMatchObject({ singleRoomCount: 1, singleSupplementTotal: 50 });
    expect(line(d, 2)).toMatchObject({ singleRoomCount: 2, singleSupplementTotal: 50 });
  });

  it('adds the supplements to the total and splits it over paying guests (FOC excluded)', async () => {
    const d = await detail();
    // Dịch vụ 11 phòng × 80 × 4 đêm = 3520; + phụ thu 180 = 3700; ÷ 20 khách trả tiền = 185.
    expect(d.totalAmount).toBe(3700);
    expect(d.totalCostAmount).toBe(3700);
    expect(d.pricePerPerson).toBe(185);
    const p = await pricing();
    expect(p.totals).toMatchObject({ totalAmount: 3700, pricePerPerson: 185 });
    expect(p.singleSupplement).toMatchObject({ auto: 180, effective: 180, manual: null, source: 'AUTO' });
  });

  it('applies the common markup once to the NET supplement', async () => {
    await as('sale')(api().patch(`/api/v1/quotations/${s.quotationId}`))
      .send({ markupPercent: 15 })
      .expect(200);
    const d = await detail();
    // Dịch vụ 3520 × 1,15 = 4048; phụ thu 180 × 1,15 = 207 → 4255; ÷ 20 = 212,75. Vốn giữ 3700.
    expect(line(d, 0)).toMatchObject({ singleSupplementPrice: 23, singleSupplementTotal: 92 });
    expect(d.totalAmount).toBe(4255);
    expect(d.totalCostAmount).toBe(3700);
    expect(d.pricePerPerson).toBe(212.75);
    expect((await pricing()).singleSupplement.auto).toBe(207);
  });

  it('changing single rooms on one line updates the total after reload', async () => {
    await as('sale')(api().patch(`/api/v1/quotations/${s.quotationId}/items/${itemIds[2]}`))
      .send({ singleRoomCount: 0 })
      .expect(200);
    const d = await detail();
    // Bỏ 2 phòng đơn chặng 3: phụ thu (80 + 50) × 1,15 = 149,5 → 4048 + 149,5 = 4197,5; ÷ 20 = 209,88.
    expect(line(d, 2)).toMatchObject({ singleRoomCount: 0, singleSupplementTotal: 0 });
    expect(d.totalAmount).toBe(4197.5);
    expect(d.pricePerPerson).toBe(209.88);
    expect((await pricing()).singleSupplement.auto).toBe(149.5);
  });

  it('a manual line supplement replaces the computed one (no rooms × nights, no markup); cost stays computed', async () => {
    const patch = (value: number | null) =>
      as('sale')(api().patch(`/api/v1/quotations/${s.quotationId}/items/${itemIds[1]}`))
        .send({ singleSupplementOverride: value })
        .expect(200);
    // Quá 2 chữ số thập phân → từ chối, không để DB làm tròn ngầm.
    for (const bad of [50.001, 50.000000001])
      await as('sale')(api().patch(`/api/v1/quotations/${s.quotationId}/items/${itemIds[1]}`))
        .send({ singleSupplementOverride: bad })
        .expect(400);
    await patch(30);
    let d = await detail();
    // Chặng 2 tự tính 1 × 1 × 50 × 1,15 = 57,5 → nhập tay 30: 4197,5 − 57,5 + 30 = 4170; ÷ 20 = 208,5.
    expect(line(d, 1)).toMatchObject({ singleSupplementOverride: 30, singleSupplementTotal: 30 });
    expect(d.totalAmount).toBe(4170);
    expect(d.pricePerPerson).toBe(208.5);
    // Vốn vẫn tự tính: dịch vụ 3520 + phụ thu NET 80 + 50 = 3650.
    expect(d.totalCostAmount).toBe(3650);
    expect((await pricing()).singleSupplement.auto).toBe(122);
    // Lưu lại dòng (đổi số lượng) → engine tính lại không ghi đè số nhập tay.
    await as('sale')(api().patch(`/api/v1/quotations/${s.quotationId}/items/${itemIds[1]}`))
      .send({ singleRoomCount: 1 })
      .expect(200);
    expect(line(await detail(), 1)).toMatchObject({ singleSupplementTotal: 30 });
    // null → quay lại tự tính.
    await patch(null);
    d = await detail();
    expect(line(d, 1)).toMatchObject({ singleSupplementOverride: null, singleSupplementTotal: 57.5 });
    expect(d.totalAmount).toBe(4197.5);
  });

  it('a new version copies single rooms and keeps the same total', async () => {
    const v = await as('sale')(api().post(`/api/v1/quotations/${s.quotationId}/versions`))
      .send({ reason: 'Kiểm tra phụ thu phòng đơn' })
      .expect(201);
    expect(v.body.totalAmount).toBe(4197.5);
    const hotel0 = v.body.items.find((x: Line) => x.name === 'Single Hotel 0');
    expect(hotel0).toMatchObject({ singleRoomCount: 2, singleSupplementTotal: 92 });
    s.v2Id = v.body.id;
  });

  it('snapshots per-line and per-option supplements on send, and the cost estimate carries the supplement cost', async () => {
    const before = await as('sale')(api().get(`/api/v1/quotations/${s.v2Id}`)).expect(200);
    expect(before.body.totalAmount).toBe(4197.5);
    await as('sale')(api().post(`/api/v1/quotations/${s.v2Id}/send`)).expect(200);
    const row = await ctx.database.db
      .selectFrom('quotation')
      .select(['exportSnapshot', 'singleRoomSupplement'])
      .where('id', '=', s.v2Id!)
      .executeTakeFirstOrThrow();
    const snap = row.exportSnapshot as {
      singleSupplementIncluded: boolean;
      total: number;
      items: { name: string; singleRooms: number; singleSupplementAmount: number }[];
    };
    expect(Number(row.singleRoomSupplement)).toBe(149.5);
    expect(snap.singleSupplementIncluded).toBe(true);
    expect(Number(snap.total)).toBe(4197.5);
    expect(snap.items.find((i) => i.name === 'Single Hotel 0')).toMatchObject({ singleRooms: 2 });
    expect(Number(snap.items.find((i) => i.name === 'Single Hotel 0')!.singleSupplementAmount)).toBe(92);
    await as('sale')(api().post(`/api/v1/quotations/${s.v2Id}/confirm`)).expect(200);
    const est = await as('sale')(api().post(`/api/v1/quotations/${s.v2Id}/cost-estimates`))
      .send({})
      .expect(201);
    // Vốn dịch vụ 11 × 80 × 4 = 3520 + vốn phụ thu NET (2 × 2 × 20) + (1 × 1 × 50) = 130 → 3650.
    expect(est.body).toMatchObject({ estimatedCost: 3650, estimatedReceipts: 4197.5, estimatedDifference: 547.5 });
    const detail = await as('sale')(api().get(`/api/v1/quotations/${s.v2Id}/cost-estimates/${est.body.id}`)).expect(200);
    const supplements = detail.body.lines.filter((l: { description: string }) =>
      l.description.endsWith('Phụ thu phòng đơn'),
    );
    expect(supplements).toHaveLength(2);
    expect(supplements.map((l: { totalAmount: number }) => l.totalAmount).sort()).toEqual([50, 80]);
  });
});
