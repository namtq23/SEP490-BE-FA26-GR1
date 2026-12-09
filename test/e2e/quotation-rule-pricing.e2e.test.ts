import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { withTransaction } from '../../src/db/transaction.js';
import { addDays, createE2EContext, login, uniqueSuffix, type E2EContext } from './setup.js';

/**
 * Giá theo quy tắc trên báo giá thật (docs/specs/spec-be-rul): engine áp khi thêm dòng, xem chuỗi giá,
 * bật/tắt có lý do, tính thử, lịch giá, lệch quy tắc + áp lại, phiên bản giữ quyết định, danh mục sự kiện.
 * Mọi quy tắc của test gắn điều kiện phân khúc riêng nên không ảnh hưởng báo giá của test khác.
 */
describe('E2E: quotation pricing rules (BE-RUL)', () => {
  let ctx: E2EContext;
  const sfx = uniqueSuffix();
  const s: Record<string, number> = {};
  const t: Record<string, string> = {};
  const tokens: Record<string, string> = {};
  const as = (who: string) => (r: request.Test) => r.set('authorization', `Bearer ${tokens[who]}`);
  const api = () => request(ctx.app);
  const start = addDays(60);
  const weekday = (iso: string) => new Date(`${iso}T00:00:00Z`).getUTCDay();
  const nextDay = (iso: string, n = 1) => {
    const d = new Date(`${iso}T00:00:00Z`);
    d.setUTCDate(d.getUTCDate() + n);
    return d.toISOString().slice(0, 10);
  };
  const ruleBody = (over: Record<string, unknown>) => ({
    serviceCategories: ['ACCOMMODATION'],
    validFrom: addDays(0),
    validTo: addDays(400),
    ...over,
    conditions: [
      { attribute: 'segment', operator: 'in', values: [String(s.segmentId)] },
      ...((over.conditions as unknown[]) ?? []),
    ],
  });
  type Line = { id: number } & Record<string, unknown>;
  const itemOf = (body: { items: Line[] }) => body.items.find((i) => i.id === s.itemId)!;

  beforeAll(async () => {
    ctx = createE2EContext();
    for (const [key, id] of [
      ['admin', 'admin@bbk.local'],
      ['staff', 'NV-LT'],
      ['manager', 'QL-LT'],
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

  it('sets up a 4★ hotel price, a tour and three rules scoped to a test segment', async () => {
    const seg = await as('admin')(api().post('/api/v1/catalog/market-segments'))
      .send({ code: `RUL_${sfx}`, name: `Quy tắc ${sfx}`, countries: ['KR'] })
      .expect(201);
    s.segmentId = seg.body.id;
    const vn = await as('staff')(api().get('/api/v1/catalog/countries')).query({ search: 'VN' }).expect(200);
    const countryId = vn.body.data.find((c: { code: string }) => c.code === 'VN').id;
    const sup = await as('staff')(api().post('/api/v1/suppliers'))
      .send({ code: `KSR-${sfx}`, name: `KS quy tắc ${sfx}`, serviceCategory: 'ACCOMMODATION', countryId })
      .expect(201);
    s.supplierId = sup.body.id;
    const hotel = await as('staff')(api().post(`/api/v1/suppliers/${s.supplierId}/hotels`))
      .send({ name: 'Rule Resort', starRating: 4 })
      .expect(201);
    const room = await as('staff')(api().post(`/api/v1/hotels/${hotel.body.id}/room-types`))
      .send({ name: 'Deluxe', maxOccupancy: 2, bedType: 'Twin' })
      .expect(201);
    s.roomTypeId = room.body.id;
    const contract = await as('staff')(api().post('/api/v1/prices/contracts'))
      .send({
        supplierId: s.supplierId,
        contractNumber: `KSR-${sfx}-2026-01`,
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
        singleSupplement: 20,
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
          code: `PAR-${sfx}`,
          name: 'Rule Travel',
          country: 'Korea',
        }))
        .returning('id')
        .executeTakeFirstOrThrow();
      const tour = await trx
        .insertInto('tour')
        .values({ code: `TR-${sfx}`, name: 'Hạ Long 3N2Đ', durationDays: 3, createdBy: s.saleId! })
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
    const tier = await ctx.database.db
      .selectFrom('starTier')
      .select('id')
      .where('stars', '=', 4)
      .where('equivalentTier', '=', 'STANDARD')
      .executeTakeFirstOrThrow();

    // Phụ thu +15% đúng đêm thứ hai của đoàn (KS 4★), early bird −5% khi đặt trước ≥ 30 ngày.
    const surcharge = await as('manager')(api().post('/api/v1/rules'))
      .send(
        ruleBody({
          name: `Phụ thu đêm ${sfx}`,
          kind: 'SURCHARGE',
          value: { mode: 'PERCENT', amount: 15 },
          conditions: [
            { attribute: 'weekday', operator: 'in', values: [String(weekday(nextDay(start)))] },
            { attribute: 'star_tier', operator: 'in', values: [String(tier.id)] },
          ],
        }),
      )
      .expect(201);
    s.surchargeId = surcharge.body.id;
    t.surchargeBody = JSON.stringify(surcharge.body);
    const early = await as('manager')(api().post('/api/v1/rules'))
      .send(
        ruleBody({
          name: `Early bird ${sfx}`,
          kind: 'DISCOUNT',
          value: { mode: 'PERCENT', amount: -5 },
          conditions: [{ attribute: 'days_before', operator: 'gte', value: 30 }],
        }),
      )
      .expect(201);
    s.earlyId = early.body.id;
  });

  it('adds a repository line and gets the cost after rules and the AUTO selling price', async () => {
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
        validUntil: addDays(30),
      })
      .expect(201);
    s.quotationId = q.body.id;
    expect(q.body.pricingDate).toBe(addDays(0));
    const res = await as('sale')(api().post(`/api/v1/quotations/${s.quotationId}/items`))
      .send({
        tourItemId: s.tourItemId,
        servicePriceId: s.priceId,
        name: 'Rule Resort 2 đêm',
        quantity: 10,
        occurrenceCount: 2,
      })
      .expect(201);
    s.itemId = res.body.items[0].id;
    // Gốc 100; đêm 2 +15, cả 2 đêm −5 → 100 + 15/2 − 5 = 102,5; bán 102,5 × 1,12 = 114,8.
    expect(itemOf(res.body)).toMatchObject({
      baseCostUnitPrice: 100,
      costUnitPrice: 102.5,
      unitPrice: 114.8,
      salePriceMode: 'AUTO',
      markupPercent: 12,
      adjustmentCount: 2,
      costTotalAmount: 2050,
      totalAmount: 2296,
    });
  });

  it('GET /pricing shows the price chain, rule summary and no drift', async () => {
    const res = await as('sale')(api().get(`/api/v1/quotations/${s.quotationId}/pricing`)).expect(200);
    const line = res.body.items[0];
    expect(line).toMatchObject({ net: { amount: 100, currencyCode: 'USD' }, costUnitPrice: 102.5 });
    expect(line.adjustments).toEqual([
      expect.objectContaining({ ruleId: s.surchargeId, unitDelta: 15, totalDelta: 150, hitOccurrences: 1 }),
      expect.objectContaining({ ruleId: s.earlyId, unitDelta: -5, totalDelta: -100, hitOccurrences: 2 }),
    ]);
    expect(res.body.totals).toMatchObject({
      baseCostAmount: 2000,
      adjustmentAmount: 50,
      totalCostAmount: 2050,
    });
    expect(res.body.rules.map((r: { state: string }) => r.state)).toEqual(['ON', 'ON']);
    expect(res.body.drift).toEqual([]);
  });

  it('Kho giá: giá thực khớp giá vốn của dòng báo giá cùng ngữ cảnh (UC-K01)', async () => {
    const line = (await as('sale')(api().get(`/api/v1/quotations/${s.quotationId}`)).expect(200)).body.items[0];
    const res = await as('sale')(api().post('/api/v1/prices/repository/effective'))
      .send({
        priceIds: [s.priceId, 999999],
        startDate: start,
        nights: 2,
        marketSegmentId: s.segmentId,
        payingGuestCount: 20,
      })
      .expect(200);
    expect(res.body.missingPriceIds).toEqual([999999]);
    const [item] = res.body.items;
    // Cùng ngữ cảnh với báo giá: NET 100, phụ thu +15 đêm 2, early bird −5 → 102,5 (khớp costUnitPrice của dòng).
    expect(item).toMatchObject({ priceId: s.priceId, netPrice: 100, effectiveUnitPrice: 102.5, adjustmentTotal: 2.5 });
    expect(item.effectiveUnitPrice).toBe(line.costUnitPrice);
    expect(item.adjustments.map((a: { ruleId: number }) => a.ruleId).sort()).toEqual(
      [s.surchargeId, s.earlyId].sort(),
    );
    // Lùi 2 ngày: không đêm nào trúng quy tắc thứ trong tuần, chỉ còn early bird (−5) → 95.
    const other = await as('sale')(api().post('/api/v1/prices/repository/effective'))
      .send({ priceIds: [s.priceId], startDate: nextDay(start, 2), nights: 2, marketSegmentId: s.segmentId })
      .expect(200);
    expect(other.body.items[0].effectiveUnitPrice).toBe(95);
    await as('sale')(api().post('/api/v1/prices/repository/effective'))
      .send({ priceIds: [], startDate: start })
      .expect(400);
  });

  it('suggests thresholds and solves the markup for a target price, then applies it (UC-Q08)', async () => {
    const get = () => as('sale')(api().get(`/api/v1/quotations/${s.quotationId}`)).expect(200);
    const before = (await get()).body;
    const suggestions = await as('sale')(api().get(`/api/v1/quotations/${s.quotationId}/pricing/suggestions`)).expect(200);
    expect(suggestions.body.pricePerPerson).toBe(before.pricePerPerson);
    expect(typeof suggestions.body.note).toBe('string');
    for (const x of suggestions.body.suggestions) {
      expect(x.savingPerPerson).toBeGreaterThan(0);
      expect(x.pricePerPerson.to).toBeLessThan(x.pricePerPerson.from);
      expect(x.reasons.length).toBeGreaterThan(0);
    }

    // Giá/khách hiện tại 2296 ÷ 20 khách = 114,8 (giá vốn 102,5) → mục tiêu 118, làm tròn lên bội 5 = 120.
    const plan = await as('sale')(api().post(`/api/v1/quotations/${s.quotationId}/pricing/target`))
      .send({ targetPricePerPerson: 118, roundTo: 5 })
      .expect(200);
    expect(plan.body).toMatchObject({ feasible: true, requestedPricePerPerson: 120, roundTo: 5 });
    expect(plan.body.current.markupPercent).toBe(12);
    expect(plan.body.proposed.pricePerPerson).toBeGreaterThanOrEqual(120);
    expect(plan.body.proposed.pricePerPerson).toBeLessThan(120.01);

    // Áp dụng bằng PATCH markup: giá thật của báo giá khớp bản xem trước.
    const applied = await as('sale')(api().patch(`/api/v1/quotations/${s.quotationId}`))
      .send({ markupPercent: plan.body.proposed.markupPercent })
      .expect(200);
    expect(applied.body.pricePerPerson).toBe(plan.body.proposed.pricePerPerson);
    await as('sale')(api().patch(`/api/v1/quotations/${s.quotationId}`)).send({ markupPercent: 12 }).expect(200);
    expect((await get()).body.pricePerPerson).toBe(before.pricePerPerson);

    const unreachable = await as('sale')(api().post(`/api/v1/quotations/${s.quotationId}/pricing/target`))
      .send({ targetPricePerPerson: 1_000_000 })
      .expect(200);
    expect(unreachable.body).toMatchObject({ feasible: false, reason: 'UNREACHABLE' });
    await as('sale')(api().post(`/api/v1/quotations/${s.quotationId}/pricing/target`)).send({}).expect(400);
    await as('sale')(api().post(`/api/v1/quotations/${s.quotationId}/pricing/target`))
      .send({ roundTo: 7 })
      .expect(400);
  });

  it('computes the single-room supplement per hotel line from the price (UC-Q05 / E1-06)', async () => {
    const pricing = () =>
      as('sale')(api().get(`/api/v1/quotations/${s.quotationId}/pricing`))
        .expect(200)
        .then((r) => r.body.singleSupplement);
    // Chưa nhập phòng đơn trên dòng → 0.
    expect(await pricing()).toMatchObject({ auto: 0, manual: null, effective: 0, source: 'AUTO' });
    const before = (await as('sale')(api().get(`/api/v1/quotations/${s.quotationId}`)).expect(200)).body;
    // 1 phòng đơn × 2 đêm × 20/đêm = 40, nhân (1 + markup chung 12%) = 44,8 — cộng vào tổng.
    const res = await as('sale')(api().patch(`/api/v1/quotations/${s.quotationId}/items/${s.itemId}`))
      .send({ singleRoomCount: 1 })
      .expect(200);
    expect(itemOf(res.body)).toMatchObject({ singleRoomCount: 1, singleSupplementTotal: 44.8 });
    expect(res.body.totalAmount).toBe(Math.round((before.totalAmount + 44.8) * 100) / 100);
    expect(await pricing()).toMatchObject({ auto: 44.8, manual: null, effective: 44.8, source: 'AUTO' });
    // Nhập tay cấp báo giá không còn tác dụng (phụ thu nhập theo dòng).
    await as('sale')(api().patch(`/api/v1/quotations/${s.quotationId}`))
      .send({ singleRoomSupplement: 55 })
      .expect(200);
    expect(await pricing()).toMatchObject({ auto: 44.8, effective: 44.8, source: 'AUTO' });
    await as('sale')(api().patch(`/api/v1/quotations/${s.quotationId}/items/${s.itemId}`))
      .send({ singleRoomCount: 0 })
      .expect(200);
  });

  it('disables a rule on a line only with a reason, and re-enables it for the whole quotation', async () => {
    const path = `/api/v1/quotations/${s.quotationId}/items/${s.itemId}/adjustments/${s.surchargeId}`;
    await as('sale')(api().patch(path)).send({ enabled: false }).expect(400);
    const off = await as('sale')(api().patch(path))
      .send({ enabled: false, reason: 'Đối tác chốt giá trọn gói' })
      .expect(200);
    expect(itemOf(off.body)).toMatchObject({ costUnitPrice: 95, unitPrice: 106.4 });
    const pricing = await as('sale')(api().get(`/api/v1/quotations/${s.quotationId}/pricing`)).expect(200);
    expect(pricing.body.items[0].adjustments[0]).toMatchObject({
      isEnabled: false,
      disabledReason: 'Đối tác chốt giá trọn gói',
      decidedBy: s.saleId,
    });
    const on = await as('sale')(
      api().patch(`/api/v1/quotations/${s.quotationId}/pricing/rules/${s.surchargeId}`),
    )
      .send({ enabled: true })
      .expect(200);
    expect(itemOf(on.body).costUnitPrice).toBe(102.5);
    await as('sale')(api().patch(`/api/v1/quotations/${s.quotationId}/pricing/rules/999999999`))
      .send({ enabled: true })
      .expect(422);
  });

  it('previews without writing and returns a price calendar per start date', async () => {
    const preview = await as('sale')(api().post(`/api/v1/quotations/${s.quotationId}/pricing/preview`))
      .send({ disabledRules: [{ ruleId: s.earlyId }] })
      .expect(200);
    // Không early bird: 100 + 7,5 = 107,5 → bán 120,4/phòng-đêm → 2408 / 20 khách.
    expect(preview.body.compare).toMatchObject({
      pricePerPerson: { from: 114.8, to: 120.4 },
      changedItemIds: [s.itemId],
    });
    const after = await as('sale')(api().get(`/api/v1/quotations/${s.quotationId}`)).expect(200);
    expect(itemOf(after.body).unitPrice).toBe(114.8);

    // Đi sau 7 ngày: cùng thứ → vẫn 1 đêm phụ thu. Đi sau 2 ngày: không đêm nào trúng thứ phụ thu.
    const cal = await as('sale')(api().post(`/api/v1/quotations/${s.quotationId}/pricing/calendar`))
      .send({ startDates: [start, nextDay(start, 7), nextDay(start, 2)] })
      .expect(200);
    expect(cal.body.days.map((d: { pricePerPerson: number }) => d.pricePerPerson)).toEqual([
      114.8, 114.8, 106.4,
    ]);
  });

  it('flags drift after a rule changes and applies it again on reprice', async () => {
    const {
      id: _id,
      code: _c,
      createdBy: _b,
      createdAt: _a,
      updatedAt: _u,
      documentRef: _d,
      supplierId: _s,
      ...body
    } = JSON.parse(t.surchargeBody!);
    await as('manager')(api().patch(`/api/v1/rules/${s.surchargeId}`))
      .send({ ...body, value: { mode: 'PERCENT', amount: 20 } })
      .expect(200);
    const pricing = await as('sale')(api().get(`/api/v1/quotations/${s.quotationId}/pricing`)).expect(200);
    expect(pricing.body.drift).toEqual([
      expect.objectContaining({
        itemId: s.itemId,
        reason: 'RULE_CHANGED',
        storedCostUnitPrice: 102.5,
        freshCostUnitPrice: 105,
      }),
    ]);
    expect(pricing.body.warnings.map((w: { code: string }) => w.code)).toContain('RULE_DRIFT');
    const repriced = await as('sale')(api().post(`/api/v1/quotations/${s.quotationId}/pricing/reprice`))
      .send({})
      .expect(200);
    expect(itemOf(repriced.body).costUnitPrice).toBe(105);
  });

  it('keeps a manual selling price, returns to AUTO on request, and reprices on header changes', async () => {
    const path = `/api/v1/quotations/${s.quotationId}/items/${s.itemId}`;
    const legacy = await as('sale')(api().patch(path)).send({ costUnitPrice: 50 }).expect(422);
    expect(legacy.body.message).toMatch(/baseCostUnitPrice/);
    const manual = await as('sale')(api().patch(path)).send({ unitPrice: 130 }).expect(200);
    expect(itemOf(manual.body)).toMatchObject({
      salePriceMode: 'MANUAL',
      unitPrice: 130,
      markupPercent: null,
    });
    const auto = await as('sale')(api().patch(path)).send({ salePriceMode: 'AUTO' }).expect(200);
    expect(itemOf(auto.body)).toMatchObject({ salePriceMode: 'AUTO', unitPrice: 117.6 });
    const header = await as('sale')(api().patch(`/api/v1/quotations/${s.quotationId}`))
      .send({ markupPercent: 20 })
      .expect(200);
    expect(itemOf(header.body).unitPrice).toBe(126);
  });

  it('a new version copies adjustments with their decisions and the pricing date', async () => {
    await as('sale')(
      api().patch(`/api/v1/quotations/${s.quotationId}/items/${s.itemId}/adjustments/${s.earlyId}`),
    )
      .send({ enabled: false, reason: 'Khách đặt muộn' })
      .expect(200);
    const v2 = await as('sale')(api().post(`/api/v1/quotations/${s.quotationId}/versions`))
      .send({})
      .expect(201);
    expect(v2.body.pricingDate).toBe(addDays(0));
    const pricing = await as('sale')(api().get(`/api/v1/quotations/${v2.body.id}/pricing`)).expect(200);
    expect(pricing.body.items[0].adjustments).toEqual([
      expect.objectContaining({ ruleId: s.surchargeId, isEnabled: true }),
      expect.objectContaining({ ruleId: s.earlyId, isEnabled: false, disabledReason: 'Khách đặt muộn' }),
    ]);
    expect(pricing.body.items[0].costUnitPrice).toBe(110);
    expect(pricing.body.drift).toEqual([]);
  });

  it('prices pax tiers with the rules (default tiers, then the stored tiers)', async () => {
    // Lúc này: phụ thu 20% đêm 2, early bird bỏ áp, markup 20% → giá bán 132/phòng-đêm.
    const path = `/api/v1/quotations/${s.quotationId}/pricing/pax-tiers`;
    const defaults = await as('sale')(api().get(path)).expect(200);
    expect(defaults.body.usingDefaultTiers).toBe(true);
    expect(defaults.body.tiers.map((t: { min: number }) => t.min)).toEqual([10, 15, 20, 25]);
    // 10 khách → 5 phòng × 2 đêm × 132 / 10; 20 + 1 FOC → 11 phòng × 2 × 132 / 20.
    expect(defaults.body.tiers[0]).toMatchObject({
      paying: 10,
      foc: 0,
      cells: [{ code: 'A', pricePerPerson: 132 }],
    });
    expect(defaults.body.tiers[2]).toMatchObject({ paying: 20, foc: 1, cells: [{ pricePerPerson: 145.2 }] });
    await as('sale')(api().put(`/api/v1/quotations/${s.quotationId}/pax-tiers`))
      .send({ tiers: [{ minPayingGuests: 15, maxPayingGuests: 19 }] })
      .expect(200);
    const stored = await as('sale')(api().get(path)).expect(200);
    expect(stored.body.usingDefaultTiers).toBe(false);
    expect(stored.body.tiers).toEqual([
      expect.objectContaining({
        min: 15,
        max: 19,
        foc: 1,
        cells: [expect.objectContaining({ pricePerPerson: 140.8 })],
      }),
    ]);
  });

  it('manages the event catalog and validates event codes in rules', async () => {
    const code = `e2e-${sfx.toLowerCase()}`.slice(0, 30);
    const created = await as('manager')(api().post('/api/v1/pricing-events'))
      .send({ code, name: 'Sự kiện E2E', ranges: [{ from: start, to: start }] })
      .expect(201);
    expect(created.body).toMatchObject({ code, disabled: false, ranges: [{ from: start, to: start }] });
    await as('manager')(api().post('/api/v1/pricing-events'))
      .send({ code, name: 'Trùng', ranges: [{ from: start, to: start }] })
      .expect(422);
    await as('sale')(api().post('/api/v1/pricing-events'))
      .send({ code: `${code}-x`.slice(0, 30), name: 'Không quyền', ranges: [{ from: start, to: start }] })
      .expect(403);
    const missing = await as('manager')(api().post('/api/v1/rules'))
      .send(
        ruleBody({
          name: `Sự kiện thiếu ${sfx}`,
          kind: 'SURCHARGE',
          value: { mode: 'PERCENT', amount: 10 },
          conditions: [{ attribute: 'event', operator: 'in', values: ['khong-co-su-kien'] }],
        }),
      )
      .expect(422);
    expect(missing.body.message).toMatch(/không có trong danh mục/);
    await as('manager')(api().post('/api/v1/rules'))
      .send(
        ruleBody({
          name: `Sự kiện ${sfx}`,
          kind: 'SURCHARGE',
          value: { mode: 'AMOUNT', amount: 10, currency: 'USD' },
          conditions: [{ attribute: 'event', operator: 'in', values: [code] }],
        }),
      )
      .expect(201);
    const list = await as('staff')(api().get('/api/v1/pricing-events')).expect(200);
    expect(list.body.map((e: { code: string }) => e.code)).toContain(code);
    const disabled = await as('manager')(api().patch(`/api/v1/pricing-events/${created.body.id}`))
      .send({ disabled: true })
      .expect(200);
    expect(disabled.body.disabled).toBe(true);
  });
});
