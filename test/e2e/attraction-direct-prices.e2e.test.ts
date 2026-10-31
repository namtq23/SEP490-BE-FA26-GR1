import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { withTransaction } from '../../src/db/transaction.js';
import { addDays, createE2EContext, login, uniqueSuffix, type E2EContext } from './setup.js';

describe('Attraction direct prices without contracts or markets', () => {
  let ctx: E2EContext;
  const tokens: Record<string, string> = {};
  const suppliers: number[] = [],
    venues: number[] = [],
    tickets: number[] = [];
  let currentId: number;
  const call = (method: 'get' | 'post', path: string, role = 'NV-NH') =>
    request(ctx.app)[method](`/api/v1${path}`).set('authorization', `Bearer ${tokens[role]}`);
  const save = (body: object, role = 'NV-NH') => call('post', '/prices/attraction-prices', role).send(body);
  const body = () => ({
    supplierId: suppliers[0],
    ticketTypeId: tickets[0],
    unitPrice: 500000,
    validFrom: addDays(-1),
    validTo: addDays(30),
  });
  beforeAll(async () => {
    ctx = createE2EContext();
    for (const role of ['NV-NH', 'NV-LT', 'SALE-01']) tokens[role] = await login(ctx.app, role);
    const countries = await call('get', '/catalog/countries').expect(200);
    const countryId = countries.body.data.find((r: { code: string }) => r.code === 'VN').id;
    for (let i = 0; i < 2; i++) {
      const s = await call('post', '/suppliers')
        .send({
          code: `DIRECT-${uniqueSuffix()}-${i}`,
          name: 'Giá vé trực tiếp - fixture',
          serviceCategory: 'ATTRACTION',
          countryId,
        })
        .expect(201);
      suppliers.push(s.body.id);
      const a = await call('post', `/suppliers/${s.body.id}/attractions`)
        .send({ name: 'Điểm tham quan thử' })
        .expect(201);
      venues.push(a.body.id);
      for (const name of i ? ['Vé ngoài NCC'] : ['Người lớn', 'Trẻ em miễn phí']) {
        const t = await call('post', `/attractions/${a.body.id}/ticket-types`).send({ name }).expect(201);
        tickets.push(t.body.id);
      }
    }
  });
  afterAll(async () => {
    try {
      if (ctx)
        await withTransaction(ctx.database.db, 1, async (trx) => {
          if (tickets.length) {
            await trx.deleteFrom('servicePrice').where('ticketTypeId', 'in', tickets).execute();
            await trx.deleteFrom('ticketType').where('id', 'in', tickets).execute();
          }
          if (venues.length) await trx.deleteFrom('attraction').where('id', 'in', venues).execute();
          if (suppliers.length) await trx.deleteFrom('supplier').where('id', 'in', suppliers).execute();
        });
    } finally {
      await ctx?.database.close();
    }
  });
  it('saves immediately to repository without creating a contract, market or approval sheet', async () => {
    const res = await save({
      ...body(),
      conditions: 'Giá tại quầy\nTài liệu tham khảo: https://example.com/prices.pdf',
      focPaidQuantity: 20,
      focFreeQuantity: 1,
    }).expect(201);
    currentId = res.body.id;
    expect(res.body).toMatchObject({
      priceContractId: null,
      contractAddendumId: null,
      seasonId: null,
      marketSegmentId: null,
      netPrice: 500000,
      isActive: true,
      focPaidQuantity: 20,
      focFreeQuantity: 1,
    });
    const repo = await call('get', '/prices/repository', 'SALE-01')
      .query({ supplierId: suppliers[0], date: addDays(0) })
      .expect(200);
    expect(repo.body.data.some((p: { id: number }) => p.id === currentId)).toBe(true);
    const contracts = await call('get', '/prices/contracts').query({ supplierId: suppliers[0] }).expect(200);
    expect(contracts.body.meta.total).toBe(0);
    const sheets = await call('get', '/price-sheets').query({ supplierId: suppliers[0] }).expect(200);
    expect(sheets.body.meta.total).toBe(0);
  });
  it('replaces a price atomically while keeping the previous ID and rejecting stale edits', async () => {
    const oldId = currentId;
    const res = await save({ ...body(), previousPriceId: oldId, unitPrice: 470000 }).expect(201);
    currentId = res.body.id;
    expect(currentId).not.toBe(oldId);
    const rows = (
      await call('get', '/prices/attraction-prices').query({ supplierId: suppliers[0] }).expect(200)
    ).body;
    expect(rows.find((p: { id: number }) => p.id === oldId)).toMatchObject({
      isActive: false,
      netPrice: 500000,
    });
    expect(rows.find((p: { id: number }) => p.id === currentId)).toMatchObject({
      isActive: true,
      netPrice: 470000,
    });
    await save({ ...body(), previousPriceId: oldId, unitPrice: 400000 }).expect(409);
  });
  it('blocks overlaps and rolls back deactivation when replacement overlaps another interval', async () => {
    await save(body()).expect(422);
    await save({ ...body(), validFrom: addDays(31), validTo: addDays(60) }).expect(201);
    await save({ ...body(), previousPriceId: currentId, validTo: addDays(45) }).expect(422);
    const rows = (
      await call('get', '/prices/attraction-prices').query({ supplierId: suppliers[0] }).expect(200)
    ).body;
    expect(rows.find((p: { id: number }) => p.id === currentId)).toMatchObject({
      isActive: true,
      netPrice: 470000,
    });
  });
  it('supports free tickets and retains null as invalid missing amount', async () => {
    const free = await save({ ...body(), ticketTypeId: tickets[1], unitPrice: 0 }).expect(201);
    expect(free.body.netPrice).toBe(0);
    await save({ ...body(), unitPrice: null }).expect(400);
    await save({ ...body(), unitPrice: -1 }).expect(400);
    await save({ ...body(), unitPrice: 0.5 }).expect(400);
    await save({ ...body(), validTo: addDays(-2) }).expect(400);
    await save({ ...body(), focPaidQuantity: 20 }).expect(400);
    await save({ ...body(), marketSegmentId: 1 }).expect(400);
  });
  it('enforces department, role and ticket ownership on the server', async () => {
    await save(body(), 'NV-LT').expect(403);
    await save(body(), 'SALE-01').expect(403);
    await call('get', '/prices/attraction-prices', 'NV-LT').query({ supplierId: suppliers[0] }).expect(403);
    await call('get', '/prices/attraction-prices', 'SALE-01').query({ supplierId: suppliers[0] }).expect(200);
    await save({ ...body(), ticketTypeId: tickets[2] }).expect(422);
    await save({
      ...body(),
      supplierId: suppliers[1],
      ticketTypeId: tickets[2],
      previousPriceId: currentId,
    }).expect(422);
  });
});
