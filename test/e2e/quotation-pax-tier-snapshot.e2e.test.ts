import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { withTransaction } from '../../src/db/transaction.js';
import { addDays, createE2EContext, login, uniqueSuffix, type E2EContext } from './setup.js';

/**
 * UC-Q02: bảng giá theo bậc khách được tính lúc gửi và chốt vào `export_snapshot.pax_tier_prices`.
 * Bản đã gửi đọc lại đúng bảng đã chốt (không tính lại), không lộ margin/total/cờ dưới sàn.
 */
describe('E2E: UC-Q02 pax tier prices frozen in the sent snapshot', () => {
  let ctx: E2EContext;
  const sfx = uniqueSuffix();
  const s: Record<string, number> = {};
  const tokens: Record<string, string> = {};
  const as = (who: 'admin' | 'staff' | 'sale') => (r: request.Test) =>
    r.set('authorization', `Bearer ${tokens[who]}`);
  const api = () => request(ctx.app);
  const start = addDays(60);
  const nextDay = (iso: string, n: number) => {
    const d = new Date(`${iso}T00:00:00Z`);
    d.setUTCDate(d.getUTCDate() + n);
    return d.toISOString().slice(0, 10);
  };

  beforeAll(async () => {
    ctx = createE2EContext();
    tokens.admin = await login(ctx.app, 'admin@bbk.local');
    tokens.staff = await login(ctx.app, 'NV-LT');
    tokens.sale = await login(ctx.app, 'SALE-02');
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

  it('sets up a priced draft quotation for the sale team', async () => {
    const seg = await as('admin')(api().post('/api/v1/catalog/market-segments'))
      .send({ code: `PT_${sfx}`, name: `Bậc khách ${sfx}`, countries: ['KR'] })
      .expect(201);
    s.segmentId = seg.body.id;

    const vn = await as('staff')(api().get('/api/v1/catalog/countries')).query({ search: 'VN' }).expect(200);
    const countryId = vn.body.data.find((c: { code: string }) => c.code === 'VN').id;
    const sup = await as('staff')(api().post('/api/v1/suppliers'))
      .send({ code: `KSP-${sfx}`, name: `KS bậc khách ${sfx}`, serviceCategory: 'ACCOMMODATION', countryId })
      .expect(201);
    s.supplierId = sup.body.id;
    const hotel = await as('staff')(api().post(`/api/v1/suppliers/${s.supplierId}/hotels`))
      .send({ name: 'Pax Tier Resort', starRating: 4 })
      .expect(201);
    const room = await as('staff')(api().post(`/api/v1/hotels/${hotel.body.id}/room-types`))
      .send({ name: 'Deluxe', maxOccupancy: 2, bedType: 'Twin' })
      .expect(201);
    s.roomTypeId = room.body.id;
    const contract = await as('staff')(api().post('/api/v1/prices/contracts'))
      .send({
        supplierId: s.supplierId,
        contractNumber: `KSP-${sfx}-2026-01`,
        validFrom: addDays(-10),
        validTo: addDays(400),
      })
      .expect(201);
    const price = await as('staff')(api().post('/api/v1/prices/service-prices'))
      .send({
        priceContractId: contract.body.id,
        marketSegmentId: s.segmentId,
        roomTypeId: s.roomTypeId,
        unitPrice: 100,
        currencyCode: 'USD',
        pricingUnit: 'ROOM',
        validFrom: addDays(30),
        validTo: addDays(150),
      })
      .expect(201);
    s.priceId = price.body.id;

    const saleId = (await as('sale')(api().get('/api/v1/auth/me')).expect(200)).body.id;
    await withTransaction(ctx.database.db, saleId, async (trx) => {
      const partner = await trx
        .insertInto('partnerAgent')
        .values((eb) => ({
          ownerUserId: eb.selectFrom('appUser').select('id').where('employeeCode', '=', 'SALE-02'),
          code: `PTP-${sfx}`,
          name: 'Pax Tier Travel',
          country: 'Korea',
        }))
        .returning('id')
        .executeTakeFirstOrThrow();
      const tour = await trx
        .insertInto('tour')
        .values({ code: `TRP-${sfx}`, name: 'Hạ Long 3N2Đ', durationDays: 3, createdBy: saleId })
        .returning('id')
        .executeTakeFirstOrThrow();
      const day1 = await trx
        .insertInto('tourDay')
        .values({ tourId: tour.id, dayNumber: 1, title: 'Nhận phòng' })
        .returning('id')
        .executeTakeFirstOrThrow();
      const item = await trx
        .insertInto('tourItem')
        .values({
          tourDayId: day1.id,
          itemOrder: 1,
          description: 'Khách sạn 2 đêm',
          serviceCategory: 'ACCOMMODATION',
          roomTypeId: s.roomTypeId!,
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
        endDate: nextDay(start, 2),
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
        servicePriceId: s.priceId,
        name: 'Pax Tier Resort 2 đêm',
        quantity: 10,
        occurrenceCount: 2,
      })
      .expect(201);
  });

  it('computes the tier table live while the quotation is a draft', async () => {
    const res = await as('sale')(api().get(`/api/v1/quotations/${s.quotationId}/pricing/pax-tiers`)).expect(
      200,
    );
    expect(res.body.usingDefaultTiers).toBe(true);
    expect(res.body.tiers.map((t: { min: number }) => t.min)).toEqual([10, 15, 20, 25]);
    expect(res.body.tiers[0].cells[0]).toMatchObject({ code: 'A', pricePerPerson: 112 });
  });

  it('sends and freezes the customer-safe tier table into the snapshot', async () => {
    const draft = await as('sale')(api().get(`/api/v1/quotations/${s.quotationId}/pricing/pax-tiers`)).expect(
      200,
    );
    const expected = {
      currency: draft.body.currencyCode,
      options: draft.body.options.map((o: { code: string; name: string }) => ({ code: o.code, name: o.name })),
      rows: draft.body.tiers.map((t: { min: number; max: number; foc: number; cells: { code: string; pricePerPerson: number }[] }) => ({
        min: t.min,
        max: t.max,
        foc: t.foc,
        cells: t.cells.map((c) => ({ code: c.code, pricePerPerson: c.pricePerPerson })),
      })),
    };

    const sent = await as('sale')(api().post(`/api/v1/quotations/${s.quotationId}/send`)).expect(200);
    expect(sent.body.status).toBe('SENT');

    const snap = await as('sale')(api().get(`/api/v1/quotations/${s.quotationId}/snapshot`)).expect(200);
    expect(snap.body.final).toBe(true);
    expect(snap.body.sentAt).toBeTruthy();
    // Kysely CamelCasePlugin đổi sâu khóa JSON → API trả `paxTierPrices`/`pricePerPerson`.
    const frozen = snap.body.snapshot.paxTierPrices;
    expect(frozen).toEqual(expected);
    expect(frozen.options).toEqual([{ code: 'A', name: 'Báo giá' }]);
    expect(frozen.rows).toHaveLength(4);
    for (const row of frozen.rows)
      for (const cell of row.cells) expect(Object.keys(cell).sort()).toEqual(['code', 'pricePerPerson']);

    // Không lộ số nội bộ: margin, tổng tiền, cờ dưới sàn, ghi chú xe.
    const json = JSON.stringify(frozen);
    expect(json).not.toMatch(/margin|below|cost|note|vehicle|total/i);
    expect(JSON.stringify(snap.body.snapshot)).not.toMatch(/cost/i);
    // Bản gửi cũ vẫn giữ các khóa trước đây (không phá hợp đồng snapshot).
    expect(snap.body.snapshot).toMatchObject({ total: expect.any(Number) });
    expect('paxTiers' in snap.body.snapshot).toBe(true);
  });

  it('locks the sent quotation: no tier edits, no second send', async () => {
    const edit = await as('sale')(api().put(`/api/v1/quotations/${s.quotationId}/pax-tiers`))
      .send({ tiers: [{ minPayingGuests: 15, maxPayingGuests: 19 }] })
      .expect(422);
    expect(edit.body.code).toBe('BUSINESS_RULE');
    const again = await as('sale')(api().post(`/api/v1/quotations/${s.quotationId}/send`)).expect(422);
    expect(again.body.message).toMatch(/đã gửi/i);
  });

  it('keeps version 1 frozen while version 2 freezes its own table', async () => {
    const before = (
      await as('sale')(api().get(`/api/v1/quotations/${s.quotationId}/snapshot`)).expect(200)
    ).body.snapshot.paxTierPrices;

    const v2 = await as('sale')(api().post(`/api/v1/quotations/${s.quotationId}/versions`))
      .send({ reason: 'UC-Q02 đổi giá bán' })
      .expect(201);
    expect(v2.body.versionNumber).toBe(2);
    await as('sale')(api().patch(`/api/v1/quotations/${v2.body.id}`))
      .send({ markupPercent: 25 })
      .expect(200);
    const draft2 = await as('sale')(api().get(`/api/v1/quotations/${v2.body.id}/pricing/pax-tiers`)).expect(
      200,
    );
    expect(draft2.body.tiers[0].cells[0].pricePerPerson).not.toBe(before.rows[0].cells[0].price_per_person);

    await as('sale')(api().post(`/api/v1/quotations/${v2.body.id}/send`)).expect(200);
    const snap2 = await as('sale')(api().get(`/api/v1/quotations/${v2.body.id}/snapshot`)).expect(200);
    expect(snap2.body.snapshot.paxTierPrices.rows[0].cells[0].pricePerPerson).toBe(
      draft2.body.tiers[0].cells[0].pricePerPerson,
    );

    const after = (
      await as('sale')(api().get(`/api/v1/quotations/${s.quotationId}/snapshot`)).expect(200)
    ).body.snapshot.paxTierPrices;
    expect(after).toEqual(before);
  });
});
