import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { withTransaction } from '../../src/db/transaction.js';
import {
  addDays,
  createE2EContext,
  login,
  revokePermission,
  uniqueSuffix,
  type E2EContext,
} from './setup.js';

describe('Attraction price sheets: real workflow and department isolation', () => {
  let ctx: E2EContext;
  const tokens: Record<string, string> = {};
  const prefix = `ATT-${uniqueSuffix()}`;
  const suppliers: number[] = [],
    venues: number[] = [],
    tickets: number[] = [],
    contracts: number[] = [],
    sheets: number[] = [];
  let seasonId: number;
  let retiredSegmentId: number;
  let segments: number[];
  const from = addDays(-1),
    to = addDays(30);
  const call = (method: 'get' | 'post' | 'put' | 'patch', path: string, role = 'NV-NH') =>
    request(ctx.app)[method](`/api/v1${path}`).set('authorization', `Bearer ${tokens[role]}`);
  const save = (patches: object[], id = sheets[0]) =>
    call('put', `/price-sheets/${id}/cells`).send({ patches });
  // Luồng chờ duyệt: nhân viên không có quyền gửi thẳng (mặc định có, xem 0050).
  const restores: (() => Promise<void>)[] = [];

  beforeAll(async () => {
    ctx = createE2EContext();
    restores.push(await revokePermission(ctx.app, 'NV-NH', 'price_sheet.submit_direct'));
    for (const role of ['NV-NH', 'QL-NH', 'NV-LT', 'QL-LT', 'SALE-01', 'QT-ADMIN'])
      tokens[role] = await login(ctx.app, role);
    const countries = await call('get', '/catalog/countries').query({ search: 'VN' }).expect(200);
    const countryId = countries.body.data.find((r: { code: string }) => r.code === 'VN').id;
    const season = await call('post', '/catalog/seasons', 'QT-ADMIN')
      .send({ code: `AT_${uniqueSuffix().slice(-8)}`, name: prefix, startDate: from, endDate: to })
      .expect(201);
    seasonId = season.body.id;
    for (let i = 0; i < 2; i++) {
      const supplier = await call('post', '/suppliers')
        .send({
          code: `${prefix}-${i}`,
          name: `${prefix} Supplier ${i}`,
          serviceCategory: 'ATTRACTION',
          countryId,
        })
        .expect(201);
      suppliers.push(supplier.body.id);
      const venue = await call('post', `/suppliers/${supplier.body.id}/attractions`)
        .send({ name: `${prefix} Venue ${i}` })
        .expect(201);
      venues.push(venue.body.id);
      for (const category of i ? ['ADULT'] : ['ADULT', 'CHILD']) {
        const ticket = await call('post', `/attractions/${venue.body.id}/ticket-types`)
          .send({
            name: category,
            visitorCategory: category,
            eligibilityConditions: category === 'CHILD' ? '6–11 tuổi' : 'Từ 12 tuổi',
          })
          .expect(201);
        tickets.push(ticket.body.id);
      }
      const contract = await call('post', '/prices/contracts')
        .send({
          supplierId: supplier.body.id,
          contractNumber: `${prefix}-${i}`,
          validFrom: from,
          validTo: to,
        })
        .expect(201);
      contracts.push(contract.body.id);
      const sheet = await call('post', '/price-sheets')
        .send({
          supplierId: supplier.body.id,
          contractId: contract.body.id,
          seasonId,
          ...(i === 1
            ? {
                documentUrl: 'https://example.com/prices.pdf',
                contractDocumentUrl: 'https://example.com/contract.png',
              }
            : {}),
        })
        .expect(201);
      sheets.push(sheet.body.id);
    }
    const detail = await call('get', `/price-sheets/${sheets[0]}`).expect(200);
    segments = detail.body.segments.map((s: { id: number }) => s.id);
  });
  afterAll(async () => {
    try {
      for (const restore of restores) await restore();
      if (ctx)
        await withTransaction(ctx.database.db, 1, async (trx) => {
          if (contracts.length)
            await trx.deleteFrom('servicePrice').where('priceContractId', 'in', contracts).execute();
          if (suppliers.length) {
            const allSheets = await trx
              .selectFrom('priceSheet')
              .select('id')
              .where('supplierId', 'in', suppliers)
              .execute();
            const ids = allSheets.map((s) => s.id);
            if (ids.length) {
              await trx.deleteFrom('priceSheetCell').where('priceSheetId', 'in', ids).execute();
              await trx.deleteFrom('priceSheetApprovalHistory').where('priceSheetId', 'in', ids).execute();
              await trx
                .updateTable('priceSheet')
                .set({ previousVersionId: null })
                .where('id', 'in', ids)
                .execute();
              await trx.deleteFrom('priceSheet').where('id', 'in', ids).execute();
            }
          }
          if (contracts.length) await trx.deleteFrom('priceContract').where('id', 'in', contracts).execute();
          if (tickets.length) await trx.deleteFrom('ticketType').where('id', 'in', tickets).execute();
          if (venues.length) await trx.deleteFrom('attraction').where('id', 'in', venues).execute();
          if (suppliers.length) await trx.deleteFrom('supplier').where('id', 'in', suppliers).execute();
          if (seasonId) await trx.deleteFrom('season').where('id', '=', seasonId).execute();
          if (retiredSegmentId)
            await trx.deleteFrom('marketSegment').where('id', '=', retiredSegmentId).execute();
        });
    } finally {
      await ctx?.database.close();
    }
  });
  it('stores both document kinds independently and preserves the other when clearing one', async () => {
    expect((await call('get', `/price-sheets/${sheets[1]}`).expect(200)).body.sheet.documentUrl).toBe(
      'https://example.com/prices.pdf',
    );
    expect((await call('get', `/prices/contracts/${contracts[1]}`).expect(200)).body.documentUrl).toBe(
      'https://example.com/contract.png',
    );
    const id = sheets[0];
    const sheetUrl = 'https://res.cloudinary.com/demo/raw/upload/practice-price.pdf';
    const contractUrl = 'https://res.cloudinary.com/demo/image/upload/practice-contract.png';
    await call('patch', `/price-sheets/${id}`)
      .send({ documentUrl: sheetUrl, contractDocumentUrl: contractUrl })
      .expect(200);
    expect((await call('get', `/price-sheets/${id}`).expect(200)).body.sheet.documentUrl).toBe(sheetUrl);
    expect((await call('get', `/prices/contracts/${contracts[0]}`).expect(200)).body.documentUrl).toBe(
      contractUrl,
    );
    await call('patch', `/price-sheets/${id}`).send({ contractDocumentUrl: '' }).expect(200);
    expect((await call('get', `/price-sheets/${id}`).expect(200)).body.sheet.documentUrl).toBe(sheetUrl);
    expect((await call('get', `/prices/contracts/${contracts[0]}`).expect(200)).body.documentUrl).toBeNull();
    await call('patch', `/price-sheets/${id}`).send({ contractDocumentUrl: contractUrl }).expect(200);
    await call('patch', `/price-sheets/${id}`).send({ documentUrl: null }).expect(200);
    expect((await call('get', `/prices/contracts/${contracts[0]}`).expect(200)).body.documentUrl).toBe(
      contractUrl,
    );
    await call('patch', `/price-sheets/${id}`, 'NV-LT').send({ contractDocumentUrl: '' }).expect(403);
    await call('patch', `/price-sheets/${id}`).send({ documentUrl: 'not-a-url' }).expect(400);
    await call('patch', `/price-sheets/${id}`).send({ contractDocumentUrl: null }).expect(200);
  });
  it('scopes list counts and every detail/write entry point to department', async () => {
    const own = await call('get', '/price-sheets').query({ search: prefix }).expect(200);
    expect(own.body.meta.total).toBe(2);
    const other = await call('get', '/price-sheets', 'NV-LT')
      .query({ search: prefix, serviceType: 'attraction', pageSize: 1 })
      .expect(200);
    expect(other.body).toMatchObject({ data: [], meta: { total: 0 } });
    for (const suffix of ['', '/cells', '/history', '/copy-sources'])
      await call('get', `/price-sheets/${sheets[0]}${suffix}`, 'NV-LT').expect(403);
    await call('put', `/price-sheets/${sheets[0]}/cells`, 'NV-LT')
      .send({ patches: [{ serviceItemId: tickets[0], marketSegmentId: segments[0], commonPrice: 123 }] })
      .expect(403);
    await call('post', '/price-sheets', 'NV-LT')
      .send({ supplierId: suppliers[0], contractId: contracts[0], seasonId })
      .expect(403);
  });
  it('keeps retired segment history but excludes it from cells, progress and the price repository', async () => {
    const segment = await call('post', '/catalog/market-segments', 'QT-ADMIN')
      .send({ code: `RET_${uniqueSuffix().slice(-8)}`, name: 'Retired test segment' })
      .expect(201);
    retiredSegmentId = segment.body.id;
    await save([
      { serviceItemId: tickets[0], marketSegmentId: retiredSegmentId, commonPrice: 210000 },
    ]).expect(200);
    await call('post', '/prices/service-prices')
      .send({
        ticketTypeId: tickets[0],
        priceContractId: contracts[0],
        marketSegmentId: retiredSegmentId,
        unitPrice: 210000,
        currencyCode: 'VND',
        pricingUnit: 'PERSON',
        validFrom: from,
        validTo: to,
      })
      .expect(201);
    await call('patch', `/catalog/market-segments/${retiredSegmentId}/status`, 'QT-ADMIN')
      .send({ disabled: true })
      .expect(200);
    const detail = await call('get', `/price-sheets/${sheets[0]}`).expect(200);
    expect(detail.body.segments.some((s: { id: number }) => s.id === retiredSegmentId)).toBe(false);
    expect(detail.body.cells).toHaveLength(0);
    const list = await call('get', '/price-sheets').query({ supplierId: suppliers[0] }).expect(200);
    expect(list.body.data[0].progress).toMatchObject({ filled: 0, total: segments.length * 2 });
    const prices = await call('get', '/prices/repository', 'SALE-01')
      .query({ supplierId: suppliers[0], date: addDays(0) })
      .expect(200);
    expect(prices.body.meta.total).toBe(0);
  });
  it('rejects missing values, foreign tickets, malformed FOC and unsupported fields atomically', async () => {
    await call('post', `/price-sheets/${sheets[0]}/submit`).expect(422);
    const valid = { serviceItemId: tickets[0], marketSegmentId: segments[0], commonPrice: 200000 };
    for (const bad of [
      { serviceItemId: tickets[2] },
      { marketSegmentId: 999999 },
      { commonPrice: 0 },
      { offerPrice: 0 },
      { commonPrice: 10.5 },
      { singleSupplement: 10 },
      { extraKmPrice: 10 },
      { focPaidQuantity: 20 },
    ])
      await save([{ ...valid, ...bad }]).expect(422);
    await save([valid, { ...valid, serviceItemId: tickets[2] }]).expect(422);
    await save([valid, valid]).expect(422);
    expect((await call('get', `/price-sheets/${sheets[0]}/cells`)).body).toHaveLength(0);
  });
  it('persists complete prices with null offer, guest-specific FOC and notes', async () => {
    const patches = tickets.slice(0, 2).flatMap((id, index) =>
      segments.map((segment) => ({
        serviceItemId: id,
        marketSegmentId: segment,
        commonPrice: index ? 100000 : 200000,
        offerPrice: index ? null : 180000,
        focPaidQuantity: index ? null : 20,
        focFreeQuantity: index ? null : 1,
        note: index ? 'Trẻ em 6–11 tuổi' : 'Đã gồm ăn trưa',
      })),
    );
    await call('put', `/price-sheets/${sheets[0]}/cells`)
      .send({ patches, meta: { action: 'imported' } })
      .expect(200);
    const detail = await call('get', `/price-sheets/${sheets[0]}`).expect(200);
    expect(detail.body.cells).toHaveLength(segments.length * 2);
    expect(
      detail.body.cells.find((c: { ticketTypeId: number }) => c.ticketTypeId === tickets[1]),
    ).toMatchObject({ offerPrice: null, commonPrice: 100000, focFreeQuantity: null });
  });
  it('locks pending, scopes approvals, returns with reason and accepts resubmission', async () => {
    await call('post', `/price-sheets/${sheets[0]}/submit`).expect(200);
    await call('patch', `/price-sheets/${sheets[0]}`)
      .send({ contractDocumentUrl: 'https://example.com/blocked.pdf' })
      .expect(409);
    await save([{ serviceItemId: tickets[0], marketSegmentId: segments[0], commonPrice: 300000 }]).expect(
      409,
    );
    await call('post', `/approvals/${sheets[0]}/approve`)
      .send({ effectiveFrom: from, effectiveTo: to })
      .expect(403);
    await call('post', `/approvals/${sheets[0]}/approve`, 'QL-LT')
      .send({ effectiveFrom: from, effectiveTo: to })
      .expect(403);
    const queue = await call('get', '/approvals', 'QL-LT').query({ serviceTypes: 'attraction' }).expect(200);
    expect(queue.body).toEqual([]);
    await call('post', `/approvals/${sheets[0]}/return`, 'QL-NH')
      .send({ reason: 'wrong_price', note: 'Kiểm tra lại giá' })
      .expect(200);
    await save([{ serviceItemId: tickets[0], marketSegmentId: segments[0], offerPrice: 175000 }]).expect(200);
    await call('post', `/price-sheets/${sheets[0]}/submit`).expect(200);
  });
  it('retains legacy contract prices and versions without offering them in the direct ticket repository', async () => {
    await call('post', `/approvals/${sheets[0]}/approve`, 'QL-NH')
      .send({ effectiveFrom: from, effectiveTo: to, note: 'E2E approved' })
      .expect(200);
    const prices = await call('get', '/prices/repository', 'SALE-01')
      .query({ supplierId: suppliers[0], date: addDays(0), pageSize: 100 })
      .expect(200);
    expect(prices.body.meta.total).toBe(0);
    const legacy = await call('get', '/prices/service-prices')
      .query({ priceContractId: contracts[0], isActive: true, pageSize: 100 })
      .expect(200);
    expect(legacy.body.data.filter((p: { seasonId: number | null }) => p.seasonId === seasonId)).toHaveLength(
      segments.length * 2,
    );
    expect(legacy.body.data.some((p: { netPrice: number }) => p.netPrice === 175000)).toBe(true);
    const outside = await call('get', '/prices/repository', 'SALE-01')
      .query({ supplierId: suppliers[0], date: addDays(31) })
      .expect(200);
    expect(outside.body.meta.total).toBe(0);
    await save([{ serviceItemId: tickets[0], marketSegmentId: segments[0], offerPrice: 160000 }]).expect(409);
    const history = await call('get', `/price-sheets/${sheets[0]}/history`).expect(200);
    for (const action of [
      'created',
      'imported',
      'edited',
      'submitted',
      'returned',
      'resubmitted',
      'approved',
    ])
      expect(history.body.some((h: { action: string }) => h.action === action)).toBe(true);
    const next = await call('post', `/price-sheets/${sheets[0]}/new-version`).expect(201);
    const id = next.body.id;
    const patch = { serviceItemId: tickets[0], marketSegmentId: segments[0], offerPrice: 170000 };
    await call('put', `/price-sheets/${id}/cells`)
      .send({ patches: [patch], meta: { sourceSheetId: sheets[1] } })
      .expect(422);
    await save([patch], id).expect(200);
    const old = await call('get', `/price-sheets/${sheets[0]}/cells`).expect(200);
    expect(
      old.body.find(
        (c: { ticketTypeId: number; marketSegmentId: number }) =>
          c.ticketTypeId === tickets[0] && c.marketSegmentId === segments[0],
      ).offerPrice,
    ).toBe(175000);
    await call('post', `/price-sheets/${id}/submit`).expect(200);
    await call('post', `/approvals/${id}/approve`, 'QL-NH')
      .send({ effectiveFrom: addDays(-2), effectiveTo: to })
      .expect(422);
    await call('post', `/approvals/${id}/approve`, 'QL-NH')
      .send({ effectiveFrom: from, effectiveTo: to })
      .expect(200);
    const refreshed = await call('get', '/prices/repository', 'SALE-01')
      .query({ supplierId: suppliers[0], date: addDays(0), pageSize: 100 })
      .expect(200);
    expect(refreshed.body.meta.total).toBe(0);
    const legacyNext = await call('get', '/prices/service-prices')
      .query({ priceContractId: contracts[0], isActive: true, pageSize: 100 })
      .expect(200);
    expect(
      legacyNext.body.data.filter((p: { seasonId: number | null }) => p.seasonId === seasonId),
    ).toHaveLength(segments.length * 2);
    expect(legacyNext.body.data.some((p: { netPrice: number }) => p.netPrice === 170000)).toBe(true);
    expect((await call('get', `/price-sheets/${sheets[0]}`)).body.sheet.status).toBe('EXPIRED');
    const hiddenId = legacyNext.body.data.find(
      (p: { seasonId: number | null }) => p.seasonId === seasonId,
    ).id;
    await call('post', `/prices/service-prices/${hiddenId}/deactivate`).expect(200);
    const visible = await call('get', '/prices/repository', 'SALE-01')
      .query({ supplierId: suppliers[0], date: addDays(0), pageSize: 100 })
      .expect(200);
    expect(visible.body.meta.total).toBe(0);
    const stillActive = await call('get', '/prices/service-prices')
      .query({ priceContractId: contracts[0], isActive: true, pageSize: 100 })
      .expect(200);
    expect(
      stillActive.body.data.filter((p: { seasonId: number | null }) => p.seasonId === seasonId),
    ).toHaveLength(segments.length * 2 - 1);
  });
});
