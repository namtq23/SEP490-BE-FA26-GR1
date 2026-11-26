import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createE2EContext, login, uniqueSuffix, type E2EContext } from './setup.js';

describe('Kho giá: lọc theo hạng sao KS', () => {
  let ctx: E2EContext;
  let token: string;
  const priceIds: number[] = [];
  const supplierIds: number[] = [];
  const prefix = 'STAR-' + uniqueSuffix();
  const call = (method: 'get' | 'post', path: string) =>
    request(ctx.app)
      [method]('/api/v1' + path)
      .set('Authorization', 'Bearer ' + token);
  let tier4Id: number;
  let tier5Id: number;

  beforeAll(async () => {
    ctx = createE2EContext();
    token = await login(ctx.app, 'NV-LT');
    const countries = await call('get', '/catalog/countries').query({ search: 'VN' }).expect(200);
    const countryId = countries.body.data.find((row: { code: string }) => row.code === 'VN').id;
    const tiers = await call('get', '/catalog/star-tiers').expect(200);
    tier4Id = tiers.body.find(
      (t: { stars: number; equivalentTier: string }) => t.stars === 4 && t.equivalentTier === 'STANDARD',
    ).id;
    tier5Id = tiers.body.find(
      (t: { stars: number; equivalentTier: string }) => t.stars === 5 && t.equivalentTier === 'INTERNATIONAL',
    ).id;

    for (const [suffix, starRating, equivalentTier] of [
      ['4S', 4, 'STANDARD'],
      ['5S', 5, 'INTERNATIONAL'],
    ] as const) {
      const supplier = await call('post', '/suppliers')
        .send({ code: prefix + '-' + suffix, name: prefix + ' ' + suffix, serviceCategory: 'ACCOMMODATION', countryId })
        .expect(201);
      supplierIds.push(supplier.body.id);
      const hotel = await call('post', '/suppliers/' + supplier.body.id + '/hotels')
        .send({ name: prefix + ' ' + suffix, starRating, equivalentTier })
        .expect(201);
      const room = await call('post', '/hotels/' + hotel.body.id + '/room-types')
        .send({ name: 'Deluxe', maxOccupancy: 2 })
        .expect(201);
      const price = await call('post', '/prices/service-prices')
        .send({
          roomTypeId: room.body.id,
          unitPrice: 100,
          currencyCode: 'USD',
          pricingUnit: 'ROOM',
          validFrom: '2026-01-01',
          validTo: '2027-12-31',
        })
        .expect(201);
      priceIds.push(price.body.id);
    }
  });
  afterAll(async () => {
    try {
      for (const id of priceIds) await call('post', '/prices/service-prices/' + id + '/deactivate').expect(200);
      for (const id of supplierIds) await call('post', '/suppliers/' + id + '/deactivate').expect(200);
    } finally {
      await ctx?.database.close();
    }
  });

  it('chỉ trả giá của KS khớp hạng sao và gán đúng starTierId', async () => {
    const result = await call('get', '/prices/repository')
      .query({ search: prefix, starTierIds: String(tier4Id) })
      .expect(200);
    expect(result.body.meta.total).toBe(1);
    expect(result.body.data[0]).toMatchObject({ starTierId: tier4Id });
  });
  it('lọc theo nhiều hạng cùng lúc', async () => {
    const result = await call('get', '/prices/repository')
      .query({ search: prefix, starTierIds: `${tier4Id},${tier5Id}` })
      .expect(200);
    expect(result.body.meta.total).toBe(2);
  });
  it('starTierIds không hợp lệ -> 400', async () => {
    await call('get', '/prices/repository').query({ starTierIds: 'abc' }).expect(400);
  });
});
