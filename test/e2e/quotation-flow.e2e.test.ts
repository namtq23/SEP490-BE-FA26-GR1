import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { withTransaction } from '../../src/db/transaction.js';
import { addDays, createE2EContext, login, uniqueSuffix, type E2EContext } from './setup.js';

/**
 * Luồng chính: admin tạo nhân viên giá → nhân viên giá nhập NCC/KS/hạng phòng/HĐ/giá →
 * kho giá → Sale (SALE-02) lập báo giá → gửi → xác nhận → phiên bản → dự toán.
 * Quản trị chỉ làm phần quản trị (tạo người dùng, phân khúc, khoá tài khoản) — không lập báo giá.
 * Chạy với DB của docker compose: `docker compose up -d db && npm run test:e2e`.
 */
describe('E2E: price repository → quotation lifecycle', () => {
  let ctx: E2EContext;
  const sfx = uniqueSuffix();
  const s: Record<string, number> = {};
  let adminToken = '';
  let staffToken = '';
  let saleToken = '';
  const asAdmin = (r: request.Test) => r.set('authorization', `Bearer ${adminToken}`);
  const asStaff = (r: request.Test) => r.set('authorization', `Bearer ${staffToken}`);
  const asSale = (r: request.Test) => r.set('authorization', `Bearer ${saleToken}`);
  const api = () => request(ctx.app);

  beforeAll(async () => {
    ctx = createE2EContext();
    adminToken = await login(ctx.app, 'admin@bbk.local');
    saleToken = await login(ctx.app, 'SALE-02');
    s.saleId = (await asSale(request(ctx.app).get('/api/v1/auth/me')).expect(200)).body.id;
  });

  afterAll(async () => {
    try {
      // Confirmed quotation history must remain, but its test segment must not pollute live matrices.
      if (ctx && adminToken && s.segmentId)
        await asAdmin(api().patch(`/api/v1/catalog/market-segments/${s.segmentId}/status`))
          .send({ disabled: true })
          .expect(200);
    } finally {
      await ctx?.database.close();
    }
  });

  it('logs in the dev admin and returns roles + permissions on /auth/me', async () => {
    const res = await asAdmin(api().get('/api/v1/auth/me')).expect(200);
    expect(res.body.employeeCode).toBe('QT-ADMIN');
    // Quản trị không kiêm Sale (issue #16): có user.admin, không có quyền báo giá.
    expect(res.body.roles.map((r: { code: string }) => r.code)).toEqual(['QUAN_TRI']);
    expect(res.body.permissions).toEqual(expect.arrayContaining(['user.admin']));
    expect(res.body.permissions).not.toContain('quotation.manage');
    s.adminId = res.body.id;
  });

  it('admin creates a pricing staff user (NHAN_VIEN_GIA) who can log in', async () => {
    const roles = await asAdmin(api().get('/api/v1/catalog/roles')).expect(200);
    const departments = await asAdmin(api().get('/api/v1/catalog/departments')).expect(200);
    const res = await asAdmin(api().post('/api/v1/users'))
      .send({
        employeeCode: `NVG-${sfx}`,
        firstName: 'Mai',
        lastName: 'Trần',
        email: `nvg-${sfx.toLowerCase()}@bbk.local`,
        password: 'Staff@12345',
        roleIds: [roles.body.find((r: { code: string }) => r.code === 'NHAN_VIEN_GIA').id],
        departmentIds: [departments.body.find((d: { code: string }) => d.code === 'LUU_TRU').id],
      })
      .expect(201);
    s.staffId = res.body.id;
    staffToken = await login(ctx.app, `NVG-${sfx}`, 'Staff@12345');
  });

  it('a user without quotation.manage gets 403 on quotation writes', async () => {
    const res = await asStaff(api().post('/api/v1/quotations')).send({}).expect(403);
    expect(res.body).toMatchObject({ statusCode: 403, code: 'FORBIDDEN' });
  });

  it('admin creates a market segment', async () => {
    const res = await asAdmin(api().post('/api/v1/catalog/market-segments'))
      .send({ code: `SEG_${sfx}`, name: 'Đông Á', countries: ['TW'] })
      .expect(201);
    s.segmentId = res.body.id;
  });

  it('staff creates an ACCOMMODATION supplier, hotel and room type', async () => {
    // Khu vực VN có sẵn từ migration 0004_supplier_country.
    const vn = await asStaff(api().get('/api/v1/catalog/countries')).query({ search: 'VN' }).expect(200);
    const countryId = vn.body.data.find((c: { code: string }) => c.code === 'VN').id;
    const sup = await asStaff(api().post('/api/v1/suppliers'))
      .send({ code: `KS-${sfx}`, name: `Khách sạn E2E ${sfx}`, serviceCategory: 'ACCOMMODATION', countryId })
      .expect(201);
    s.supplierId = sup.body.id;
    await asStaff(api().post(`/api/v1/suppliers/${s.supplierId}/contacts`))
      .send({ name: 'Chị Hoa', phone: '0900000000', isPrimary: true })
      .expect(201);
    const hotel = await asStaff(api().post(`/api/v1/suppliers/${s.supplierId}/hotels`))
      .send({ name: 'Biển Xanh Resort', starRating: 4 })
      .expect(201);
    s.hotelId = hotel.body.id;
    const room = await asStaff(api().post(`/api/v1/hotels/${s.hotelId}/room-types`))
      .send({ name: 'Deluxe Twin', maxOccupancy: 2, bedType: 'Twin' })
      .expect(201);
    s.roomTypeId = room.body.id;
    const detail = await asStaff(api().get(`/api/v1/hotels/${s.hotelId}`)).expect(200);
    expect(detail.body.roomTypes).toHaveLength(1);
  });

  it('staff creates a contract and a service price (netPrice computed by DB)', async () => {
    const contract = await asStaff(api().post('/api/v1/prices/contracts'))
      .send({
        supplierId: s.supplierId,
        contractNumber: `KS-${sfx}-2026-01`,
        validFrom: addDays(-10),
        validTo: addDays(400),
      })
      .expect(201);
    s.contractId = contract.body.id;
    expect(contract.body.recordedBy).toBe(s.staffId);
    const price = await asStaff(api().post('/api/v1/prices/service-prices'))
      .send({
        priceContractId: s.contractId,
        marketSegmentId: s.segmentId,
        roomTypeId: s.roomTypeId,
        unitPrice: 100,
        offerPrice: 90,
        currencyCode: 'USD',
        pricingUnit: 'ROOM',
        validFrom: addDays(30),
        validTo: addDays(120),
      })
      .expect(201);
    s.priceId = price.body.id;
    expect(price.body.netPrice).toBe(90);
  });

  it('rejects a price outside the contract validity with 422 and the Vietnamese DB message', async () => {
    const res = await asStaff(api().post('/api/v1/prices/service-prices'))
      .send({
        priceContractId: s.contractId,
        roomTypeId: s.roomTypeId,
        unitPrice: 100,
        currencyCode: 'USD',
        pricingUnit: 'NIGHT',
        validFrom: addDays(30),
        validTo: addDays(500),
      })
      .expect(422);
    expect(res.body.code).toBe('BUSINESS_RULE');
    expect(res.body.message).toMatch(/vượt hiệu lực hợp đồng/);
  });

  it('the price repository returns the new price for the segment and date', async () => {
    const res = await asSale(api().get('/api/v1/prices/repository'))
      .query({
        serviceCategory: 'ACCOMMODATION',
        marketSegmentId: s.segmentId,
        date: addDays(45),
        pageSize: 100,
      })
      .expect(200);
    const row = res.body.data.find((r: { id: number }) => r.id === s.priceId);
    expect(row).toMatchObject({
      supplierId: s.supplierId,
      netPrice: 90,
      serviceName: 'Biển Xanh Resort – Deluxe Twin',
    });
    const outside = await asSale(api().get('/api/v1/prices/repository'))
      .query({ supplierId: s.supplierId, date: addDays(200) })
      .expect(200);
    expect(outside.body.data).toHaveLength(0);
  });

  it('inserts tour/partner fixtures via SQL (no module yet)', async () => {
    await withTransaction(ctx.database.db, s.saleId!, async (trx) => {
      const partner = await trx
        .insertInto('partnerAgent')
        .values((eb) => ({
          ownerUserId: eb.selectFrom('appUser').select('id').where('employeeCode', '=', 'SALE-02'),
          code: `PA-${sfx}`,
          name: 'Happy Travel TW',
          country: 'Taiwan',
        }))
        .returning('id')
        .executeTakeFirstOrThrow();
      const tour = await trx
        .insertInto('tour')
        .values({ code: `T-${sfx}`, name: 'Đà Nẵng 3N2Đ', durationDays: 3, createdBy: s.saleId! })
        .returning('id')
        .executeTakeFirstOrThrow();
      const day1 = await trx
        .insertInto('tourDay')
        .values({ tourId: tour.id, dayNumber: 1, title: 'Đón khách' })
        .returning('id')
        .executeTakeFirstOrThrow();
      const tourItem = await trx
        .insertInto('tourItem')
        .values({
          tourDayId: day1.id,
          itemOrder: 1,
          description: 'Khách sạn đêm 1',
          serviceCategory: 'ACCOMMODATION',
          roomTypeId: s.roomTypeId!,
          quantity: 10,
          unit: 'ROOM',
        })
        .returning('id')
        .executeTakeFirstOrThrow();
      Object.assign(s, { partnerId: partner.id, tourId: tour.id, tourItemId: tourItem.id });
    });
  });

  it('sale creates a quotation, adds an item from the repository and sees totals', async () => {
    const q = await asSale(api().post('/api/v1/quotations'))
      .send({
        tourId: s.tourId,
        partnerAgentId: s.partnerId,
        marketSegmentId: s.segmentId,
        startDate: addDays(45),
        endDate: addDays(47),
        payingGuestCount: 20,
        focGuestCount: 1,
        currencyCode: 'USD',
        exchangeRateBaseCurrency: 'VND',
        exchangeRate: 26000,
        markupPercent: 20,
        validUntil: addDays(30),
      })
      .expect(201);
    s.quotationId = q.body.id;
    expect(q.body).toMatchObject({ status: 'DRAFT', versionNumber: 1, createdBy: s.saleId });

    const withItem = await asSale(api().post(`/api/v1/quotations/${s.quotationId}/items`))
      .send({ tourItemId: s.tourItemId, servicePriceId: s.priceId, name: 'Biển Xanh – đêm 1', quantity: 10 })
      .expect(201);
    expect(withItem.body.items[0]).toMatchObject({
      dayNumber: 1,
      serviceCategory: 'ACCOMMODATION',
      supplierId: s.supplierId,
      unit: 'ROOM',
      costUnitPrice: 90,
      unitPrice: 108,
      costTotalAmount: 900,
    });
    expect(withItem.body).toMatchObject({ totalCostAmount: 900, totalAmount: 1080, pricePerPerson: 54 });
    expect(withItem.body.dailyTotals).toEqual([
      { dayNumber: 1, title: 'Đón khách', totalCostAmount: 900, totalAmount: 1080 },
    ]);

    await asSale(api().put(`/api/v1/quotations/${s.quotationId}/pax-tiers`))
      .send({
        tiers: [
          { minPayingGuests: 15, maxPayingGuests: 19 },
          { minPayingGuests: 20, maxPayingGuests: 24 },
        ],
      })
      .expect(200);
    await asSale(api().put(`/api/v1/quotations/${s.quotationId}/terms`))
      .send({ terms: [{ termType: 'INCLUSION', content: '2 đêm khách sạn' }] })
      .expect(200);
  });

  it('blocks sending while the selling total is below cost (BE-RUL-01)', async () => {
    const detail = await asSale(api().get(`/api/v1/quotations/${s.quotationId}`)).expect(200);
    const itemId = detail.body.items[0].id;
    const below = await asSale(api().patch(`/api/v1/quotations/${s.quotationId}/items/${itemId}`))
      .send({ unitPrice: 80 })
      .expect(200);
    expect(below.body).toMatchObject({ totalCostAmount: 900, totalAmount: 800 });
    // UC-Q03: send-check báo trước đúng lý do mà POST /send sẽ chặn.
    const check = await asSale(api().get(`/api/v1/quotations/${s.quotationId}/send-check`)).expect(200);
    expect(check.body).toMatchObject({ quotationId: s.quotationId, canSend: false });
    expect(check.body.blockers).toContainEqual(
      expect.objectContaining({ code: 'SALE_BELOW_COST', data: { gap: 100 } }),
    );
    const blocked = await asSale(api().post(`/api/v1/quotations/${s.quotationId}/send`)).expect(422);
    expect(blocked.body.message).toMatch(/Giá bán thấp hơn giá vốn/);
    await asSale(api().patch(`/api/v1/quotations/${s.quotationId}/items/${itemId}`))
      .send({ unitPrice: 108 })
      .expect(200);
    const ready = await asSale(api().get(`/api/v1/quotations/${s.quotationId}/send-check`)).expect(200);
    expect(ready.body).toMatchObject({ canSend: true, blockers: [] });
    expect(ready.body.passes.map((p: { code: string }) => p.code)).toContain('PRICES_MATCH');
  });

  it('sends (snapshot frozen, no cost) then confirms; sent quotations are locked', async () => {
    const sent = await asSale(api().post(`/api/v1/quotations/${s.quotationId}/send`)).expect(200);
    expect(sent.body.status).toBe('SENT');
    const afterSend = await asSale(api().get(`/api/v1/quotations/${s.quotationId}/send-check`)).expect(200);
    expect(afterSend.body).toMatchObject({
      canSend: false,
      blockers: [{ code: 'NOT_SENDABLE', message: 'Báo giá đã gửi' }],
    });
    const snap = await asSale(api().get(`/api/v1/quotations/${s.quotationId}/snapshot`)).expect(200);
    expect(snap.body.final).toBe(true);
    expect(snap.body.snapshot.total).toBe(1080);
    expect(JSON.stringify(snap.body.snapshot)).not.toMatch(/cost/i);

    const edit = await asSale(api().patch(`/api/v1/quotations/${s.quotationId}`))
      .send({ payingGuestCount: 25 })
      .expect(422);
    expect(edit.body.code).toBe('BUSINESS_RULE');

    const confirmed = await asSale(api().post(`/api/v1/quotations/${s.quotationId}/confirm`)).expect(200);
    expect(confirmed.body.status).toBe('CONFIRMED');
    expect(confirmed.body.confirmedAt).toBeTruthy();

    const cancel = await asSale(api().post(`/api/v1/quotations/${s.quotationId}/cancel`))
      .send({ reason: 'test' })
      .expect(422);
    expect(cancel.body.message).toMatch(/huỷ đoàn của báo giá này/);
  });

  it('creates version 2 with copied items, then options + cost estimate lock it', async () => {
    const v2 = await asSale(api().post(`/api/v1/quotations/${s.quotationId}/versions`))
      .send({ reason: '  Khách đổi lịch trình  ' })
      .expect(201);
    s.v2Id = v2.body.id;
    expect(v2.body).toMatchObject({
      versionNumber: 2,
      status: 'DRAFT',
      totalAmount: 1080,
      versionReason: 'Khách đổi lịch trình',
    });
    const persisted = await asSale(api().get(`/api/v1/quotations/${s.v2Id}`)).expect(200);
    expect(persisted.body.versionReason).toBe('Khách đổi lịch trình');
    const history = await asSale(api().get(`/api/v1/quotations/${s.v2Id}/versions`)).expect(200);
    expect(history.body.versions.find((v: { id: number }) => v.id === s.v2Id).versionReason).toBe(
      'Khách đổi lịch trình',
    );
    expect(
      history.body.versions.find((v: { id: number }) => v.id === s.quotationId).versionReason,
    ).toBeNull();
    await asSale(api().post(`/api/v1/quotations/${s.v2Id}/versions`))
      .send({ reason: '   ' })
      .expect(400);
    // Mốc "đặt trước N ngày" giữ theo bản gốc; dòng sao chép giữ giá vốn gốc và chế độ giá.
    const dates = await ctx.database.db
      .selectFrom('quotation')
      .select(['id', 'pricingDate'])
      .where('id', 'in', [s.quotationId!, s.v2Id!])
      .execute();
    expect(new Set(dates.map((d) => d.pricingDate)).size).toBe(1);
    const copied = await ctx.database.db
      .selectFrom('quotationItem')
      .select(['quotationId', 'baseCostUnitPrice', 'salePriceMode', 'focMode'])
      .where('quotationId', 'in', [s.quotationId!, s.v2Id!])
      .execute();
    const [original, copy] = copied;
    expect(copied).toHaveLength(2);
    expect(original).toMatchObject({ ...copy, quotationId: original?.quotationId });
    expect(original?.baseCostUnitPrice).toBe(90);
    expect(v2.body.items).toHaveLength(1);
    expect(v2.body.paxTiers).toHaveLength(2);
    expect(v2.body.terms).toHaveLength(1);

    const itemId = v2.body.items[0].id;
    const before = await asSale(api().get(`/api/v1/quotations/${s.quotationId}`)).expect(200);
    const changedDay = await asSale(api().put(`/api/v1/quotations/${s.v2Id}/itinerary/day`)).send({
      dayNumber: 1,
      title: 'Lịch trình bản sửa',
      description: 'Ghi chú bản sửa',
    });
    expect(changedDay.status, JSON.stringify(changedDay.body)).toBe(200);
    expect(changedDay.body.itinerary[0].title).toBe('Lịch trình bản sửa');
    expect(changedDay.body.tourId).not.toBe(before.body.tourId);
    const unchanged = await asSale(api().get(`/api/v1/quotations/${s.quotationId}`)).expect(200);
    expect(unchanged.body.itinerary).toEqual(before.body.itinerary);
    const opt = await asSale(api().post(`/api/v1/quotations/${s.v2Id}/options`))
      .send({ code: 'A', name: 'Phương án 4★', isSelected: true, itemIds: [itemId] })
      .expect(201);
    expect(opt.body.options[0]).toMatchObject({
      code: 'A',
      isSelected: true,
      totalAmount: 1080,
      itemIds: [itemId],
    });

    const withB = await asSale(api().post(`/api/v1/quotations/${s.v2Id}/options`))
      .send({ code: 'B', name: 'Phương án thay thế', itemIds: [itemId] })
      .expect(201);
    const optionIds = withB.body.options.map((o: { id: number }) => o.id);
    const added = await asSale(api().post(`/api/v1/quotations/${s.v2Id}/items`))
      .send({
        name: 'Dịch vụ xoá thử',
        dayNumber: 1,
        serviceCategory: 'ATTRACTION', // UC-D09: visa không còn thêm vào báo giá
        quantity: 1,
        unit: 'PAX',
        priceSource: 'ESTIMATE',
        sourceUnitPrice: 10,
        sourceCurrencyCode: 'USD',
        optionIds,
      })
      .expect(201);
    const temporaryId = added.body.items.find((i: { name: string }) => i.name === 'Dịch vụ xoá thử').id;
    const moved = await asSale(api().patch(`/api/v1/quotations/${s.v2Id}/items/${temporaryId}`))
      .send({ dayNumber: 2 })
      .expect(200);
    expect(moved.body.items.find((i: { id: number }) => i.id === temporaryId)).toMatchObject({
      dayNumber: 2,
      serviceCategory: 'ATTRACTION',
    });
    const removed = await asSale(api().delete(`/api/v1/quotations/${s.v2Id}/items/${temporaryId}`)).expect(
      200,
    );
    expect(removed.body.items).toHaveLength(1);
    expect(removed.body.totalAmount).toBe(1080);
    for (const option of removed.body.options) expect(option.itemIds).toEqual([itemId]);
    const repositoryLine = await asSale(api().post(`/api/v1/quotations/${s.v2Id}/items`))
      .send({
        dayNumber: 1,
        serviceCategory: 'ACCOMMODATION',
        servicePriceId: s.priceId,
        name: 'Giá kho gắn vào ngày',
        quantity: 1,
        optionIds,
      })
      .expect(201);
    const rateLine = repositoryLine.body.items.find(
      (i: { name: string }) => i.name === 'Giá kho gắn vào ngày',
    );
    expect(rateLine).toMatchObject({
      dayNumber: 1,
      serviceCategory: 'ACCOMMODATION',
      supplierId: s.supplierId,
      costUnitPrice: 90,
    });
    await asSale(api().delete(`/api/v1/quotations/${s.v2Id}/items/${rateLine.id}`)).expect(200);
    // A foreign quotation id must not remove memberships from the actual owner's quotation.
    await asSale(api().delete(`/api/v1/quotations/${s.quotationId}/items/${itemId}`)).expect(422);
    const intact = await asSale(api().get(`/api/v1/quotations/${s.v2Id}`)).expect(200);
    for (const option of intact.body.options) expect(option.itemIds).toEqual([itemId]);

    // UC-Q06: bản nháp chưa được khách xác nhận → không lập dự toán, và vẫn sửa được.
    const draftEstimate = await asSale(api().post(`/api/v1/quotations/${s.v2Id}/cost-estimates`))
      .send({})
      .expect(422);
    expect(draftEstimate.body.message).toMatch(/đã được khách xác nhận/);
    await asSale(api().get(`/api/v1/quotations/${s.v2Id}/cost-estimates`)).expect(200, []);
  });

  it('builds the cost estimate of a confirmed quotation once, with lines by supplier (UC-Q06)', async () => {
    const est = await asSale(api().post(`/api/v1/quotations/${s.quotationId}/cost-estimates`))
      .send({})
      .expect(201);
    expect(est.body).toMatchObject({ estimatedCost: 900, estimatedReceipts: 1080, estimatedDifference: 180 });

    const detail = await asSale(
      api().get(`/api/v1/quotations/${s.quotationId}/cost-estimates/${est.body.id}`),
    ).expect(200);
    expect(detail.body).toMatchObject({
      id: est.body.id,
      quotationId: s.quotationId,
      versionNumber: 1,
      payingGuestCount: 20,
      focGuestCount: 1,
      currencyCode: 'USD',
      estimatedCost: 900,
      estimatedReceipts: 1080,
      estimatedDifference: 180,
    });
    expect(detail.body.estimateNumber).toMatch(/^DT-BG-/);
    expect(detail.body.lines).toEqual([
      expect.objectContaining({
        dayNumber: 1,
        categoryCode: 'ACCOMMODATION',
        supplierId: s.supplierId,
        quantity: 10,
        occurrenceCount: 1,
        unit: 'ROOM',
        unitPrice: 90,
        totalAmount: 900,
      }),
    ]);
    expect(JSON.stringify(detail.body)).not.toMatch(/sellingUnitPrice/);

    const again = await asSale(api().post(`/api/v1/quotations/${s.quotationId}/cost-estimates`))
      .send({})
      .expect(422);
    expect(again.body.message).toMatch(/đã có dự toán/);
    // Dự toán thuộc báo giá khác → 404, không lộ dữ liệu chéo.
    await asSale(api().get(`/api/v1/quotations/${s.v2Id}/cost-estimates/${est.body.id}`)).expect(404);
  });

  it('lists quotations filtered by creator and status', async () => {
    const res = await asSale(api().get('/api/v1/quotations'))
      .query({ createdBy: 'me', status: 'CONFIRMED' })
      .expect(200);
    expect(res.body.data.some((q: { id: number }) => q.id === s.quotationId)).toBe(true);
  });

  it('records the acting user in audit_log for every write', async () => {
    const rows = await ctx.database.db
      .selectFrom('auditLog')
      .select(['entityName', 'action', 'userId'])
      .where((eb) =>
        eb.or([
          eb.and([eb('entityName', '=', 'quotation'), eb('recordId', 'in', [s.quotationId!, s.v2Id!])]),
          eb.and([eb('entityName', '=', 'supplier'), eb('recordId', '=', s.supplierId!)]),
          eb.and([eb('entityName', '=', 'service_price'), eb('recordId', '=', s.priceId!)]),
        ]),
      )
      .execute();
    expect(rows.length).toBeGreaterThan(5);
    for (const r of rows) {
      const expected = r.entityName === 'quotation' ? s.saleId : s.staffId;
      expect(r.userId, `${r.entityName} ${r.action}`).toBe(expected);
    }
  });

  it('locking a user blocks login immediately', async () => {
    await asAdmin(api().post(`/api/v1/users/${s.staffId}/lock`)).expect(200);
    await asStaff(api().get('/api/v1/auth/me')).expect(401);
    const res = await api()
      .post('/api/v1/auth/login')
      .send({ login: `NVG-${sfx}`, password: 'Staff@12345' })
      .expect(403);
    expect(res.body.message).toMatch(/khoá/);
  });
});
