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
  const contractIds: number[] = [],
    seasonIds: number[] = [],
    ruleIds: number[] = [];
  const call = (method: 'get' | 'post' | 'patch', path: string, role = 'NV-NH') =>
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
    for (const role of ['NV-NH', 'NV-LT', 'SALE-01', 'QT-ADMIN', 'QL-NH', 'QL-LT'])
      tokens[role] = await login(ctx.app, role);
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
          if (contractIds.length)
            await trx.deleteFrom('priceContract').where('id', 'in', contractIds).execute();
          if (ruleIds.length) {
            await trx.deleteFrom('pricingRuleCondition').where('ruleId', 'in', ruleIds).execute();
            await trx.deleteFrom('pricingRule').where('id', 'in', ruleIds).execute();
          }
          if (seasonIds.length) await trx.deleteFrom('season').where('id', 'in', seasonIds).execute();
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
  it('persists optional contract and configured season, enforcing ownership and exact season dates', async () => {
    const year = +addDays(0).slice(0, 4);
    for (const supplierId of suppliers) {
      const contract = await call('post', '/prices/contracts')
        .send({
          supplierId,
          contractNumber: `ATT-CONTEXT-${uniqueSuffix()}`,
          validFrom: `${year}-01-01`,
          validTo: `${year + 2}-12-31`,
        })
        .expect(201);
      contractIds.push(contract.body.id);
    }
    for (const offset of [0, 75]) {
      const season = await call('post', '/catalog/seasons', 'QT-ADMIN')
        .send({
          code: `AC_${uniqueSuffix().slice(-8).toUpperCase()}`,
          name: `Mùa cảnh điểm ${offset}`,
          startDate: addDays(offset),
          endDate: addDays(offset + 20),
        })
        .expect(201);
      seasonIds.push(season.body.id);
    }
    const input = {
      ...body(),
      priceContractId: contractIds[0],
      seasonId: seasonIds[0],
      validFrom: addDays(0),
      validTo: addDays(20),
      unitPrice: 600000,
    };
    const price = await save(input).expect(201);
    expect(price.body).toMatchObject({
      priceContractId: contractIds[0],
      seasonId: seasonIds[0],
      marketSegmentId: null,
      validFrom: addDays(0),
      validTo: addDays(20),
    });
    const listed = await call('get', '/prices/attraction-prices')
      .query({ supplierId: suppliers[0] })
      .expect(200);
    expect(listed.body.some((p: { id: number }) => p.id === price.body.id)).toBe(true);
    const repository = await call('get', '/prices/repository', 'SALE-01')
      .query({ supplierId: suppliers[0], date: addDays(0) })
      .expect(200);
    expect(repository.body.data.some((p: { id: number }) => p.id === price.body.id)).toBe(true);
    await save({ ...input, previousPriceId: price.body.id, validTo: addDays(19) }).expect(422);
    await save({ ...input, previousPriceId: price.body.id, priceContractId: contractIds[1] }).expect(422);
    const rows = (
      await call('get', '/prices/attraction-prices').query({ supplierId: suppliers[0] }).expect(200)
    ).body;
    expect(rows.find((p: { id: number }) => p.id === price.body.id).isActive).toBe(true);
    const updated = await save({ ...input, previousPriceId: price.body.id, unitPrice: 610000 }).expect(201);
    expect(updated.body).toMatchObject({
      priceContractId: contractIds[0],
      seasonId: seasonIds[0],
      netPrice: 610000,
    });
    const noContract = await save({ ...input, priceContractId: null, unitPrice: 590000 }).expect(201);
    expect(noContract.body.priceContractId).toBeNull();
  });
  it('supports an all-year period and blocks a season outside the contract', async () => {
    const year = +addDays(0).slice(0, 4) + 1;
    const annual = {
      ...body(),
      priceContractId: contractIds[0],
      seasonId: null,
      validFrom: `${year}-01-01`,
      validTo: `${year}-12-31`,
    };
    const saved = await save(annual).expect(201);
    expect(saved.body).toMatchObject({
      priceContractId: contractIds[0],
      seasonId: null,
      validFrom: annual.validFrom,
      validTo: annual.validTo,
    });
    await save({ ...annual, previousPriceId: saved.body.id, validFrom: `${year}-02-01` }).expect(422);
    const short = await call('post', '/prices/contracts')
      .send({
        supplierId: suppliers[0],
        contractNumber: `ATT-SHORT-${uniqueSuffix()}`,
        validFrom: addDays(0),
        validTo: addDays(10),
      })
      .expect(201);
    contractIds.push(short.body.id);
    await save({
      ...body(),
      priceContractId: short.body.id,
      seasonId: seasonIds[0],
      validFrom: addDays(0),
      validTo: addDays(20),
    }).expect(422);
  });
  it('returns only active attraction rules matching supplier, season and dates; keeps conditional requirements', async () => {
    const base = {
      name: 'Quy tắc cảnh điểm kiểm thử',
      kind: 'SURCHARGE',
      serviceCategories: ['ATTRACTION'],
      value: { mode: 'PERCENT', amount: 10 },
      conditions: [],
      validFrom: addDays(-1),
      validTo: addDays(120),
      status: 'ACTIVE',
    };
    const create = async (body: object, path = '/rules', role = 'QL-NH') => {
      const res = await call('post', path, role)
        .send({ ...base, ...body })
        .expect(201);
      ruleIds.push(res.body.id);
      return res.body.id as number;
    };
    const general = await create({ conditions: [{ attribute: 'group_size', operator: 'gte', value: 20 }] });
    const own = await create(
      {
        supplierId: suppliers[0],
        conditions: [{ attribute: 'season', operator: 'in', values: [String(seasonIds[0])] }],
      },
      '/rule-exceptions',
    );
    const otherSeason = await create({
      conditions: [{ attribute: 'season', operator: 'in', values: [String(seasonIds[1])] }],
    });
    const paused = await create({ status: 'PAUSED' });
    const foreign = await create({ supplierId: suppliers[1] }, '/rule-exceptions');
    // Quản lý chỉ tạo quy tắc cho dịch vụ của bộ phận mình: quy tắc khách sạn do QL-LT tạo.
    const hotel = await create({ serviceCategories: ['ACCOMMODATION'] }, '/rules', 'QL-LT');
    const wrongDates = await create({ validFrom: addDays(80), validTo: addDays(90) });
    const query = {
      supplierId: suppliers[0],
      priceContractId: contractIds[0],
      seasonId: seasonIds[0],
      validFrom: addDays(0),
      validTo: addDays(20),
    };
    const response = await call('get', '/prices/attraction-prices/rules').query(query).expect(200);
    const ids = response.body.rules.map((m: { rule: { id: number } }) => m.rule.id);
    expect(ids).toEqual(expect.arrayContaining([general, own]));
    for (const id of [otherSeason, paused, foreign, hotel, wrongDates]) expect(ids).not.toContain(id);
    expect(
      response.body.rules.find((m: { rule: { id: number } }) => m.rule.id === general).pendingConditions,
    ).toEqual([{ attribute: 'group_size', operator: 'gte', value: 20 }]);
    await call('get', '/prices/attraction-prices/rules', 'NV-LT').query(query).expect(403);
    await call('get', '/prices/attraction-prices/rules')
      .query({ ...query, validTo: addDays(19) })
      .expect(422);
    const annualYear = addDays(0).slice(0, 4);
    const annual = await call('get', '/prices/attraction-prices/rules')
      .query({ supplierId: suppliers[0], validFrom: `${annualYear}-01-01`, validTo: `${annualYear}-12-31` })
      .expect(200);
    expect(annual.body.context.seasonId).toBeNull();
    expect(annual.body.rules.some((m: { rule: { id: number } }) => m.rule.id === own)).toBe(true);
  });
  it('blocks disabled seasons and contracts still being negotiated', async () => {
    const year = addDays(0).slice(0, 4);
    const contract = await call('post', '/prices/contracts')
      .send({
        supplierId: suppliers[0],
        contractNumber: `ATT-NEG-${uniqueSuffix()}`,
        validFrom: `${year}-01-01`,
        validTo: `${year}-12-31`,
        negotiating: true,
      })
      .expect(201);
    contractIds.push(contract.body.id);
    const rejected = await save({
      ...body(),
      priceContractId: contract.body.id,
      seasonId: null,
      validFrom: `${year}-01-01`,
      validTo: `${year}-12-31`,
    }).expect(422);
    expect(rejected.body.message).toContain('đàm phán');
    await call('patch', `/catalog/seasons/${seasonIds[0]}/status`, 'QT-ADMIN')
      .send({ disabled: true })
      .expect(200);
    const blocked = await save({
      ...body(),
      priceContractId: null,
      seasonId: seasonIds[0],
      validFrom: addDays(0),
      validTo: addDays(20),
    }).expect(422);
    expect(blocked.body.message).toContain('ngừng sử dụng');
    await call('patch', `/catalog/seasons/${seasonIds[0]}/status`, 'QT-ADMIN')
      .send({ disabled: false })
      .expect(200);
  });
});
