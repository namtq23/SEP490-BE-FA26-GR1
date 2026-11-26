import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createE2EContext, login, uniqueSuffix, type E2EContext } from './setup.js';

describe('Kho giá department isolation', () => {
  let ctx: E2EContext;
  const tokens: Record<string, string> = {};
  const priceIds: number[] = [];
  const supplierIds: number[] = [];
  const prefix = 'SCOPE-' + uniqueSuffix();
  const call = (role: string, method: 'get' | 'post', path: string) =>
    request(ctx.app)
      [method]('/api/v1' + path)
      .set('Authorization', 'Bearer ' + tokens[role]);
  beforeAll(async () => {
    ctx = createE2EContext();
    for (const role of ['QT-ADMIN', 'SALE-01', 'NV-LT', 'NV-NH']) tokens[role] = await login(ctx.app, role);
    const countries = await call('NV-LT', 'get', '/catalog/countries').query({ search: 'VN' }).expect(200);
    const countryId = countries.body.data.find((row: { code: string }) => row.code === 'VN').id;
    const hotelSupplier = await call('NV-LT', 'post', '/suppliers')
      .send({ code: prefix + '-H', name: prefix + ' Hotel', serviceCategory: 'ACCOMMODATION', countryId })
      .expect(201);
    supplierIds.push(hotelSupplier.body.id);
    const hotel = await call('NV-LT', 'post', '/suppliers/' + hotelSupplier.body.id + '/hotels')
      .send({ name: prefix })
      .expect(201);
    const room = await call('NV-LT', 'post', '/hotels/' + hotel.body.id + '/room-types')
      .send({ name: 'Deluxe', maxOccupancy: 2 })
      .expect(201);
    const diningSupplier = await call('NV-LT', 'post', '/suppliers')
      .send({ code: prefix + '-V', name: prefix + ' Dining', serviceCategory: 'DINING', countryId })
      .expect(201);
    supplierIds.push(diningSupplier.body.id);
    const restaurant = await call('NV-LT', 'post', '/suppliers/' + diningSupplier.body.id + '/restaurants').send({ name: prefix }).expect(201);
    const menu = await call('NV-LT', 'post', '/restaurants/' + restaurant.body.id + '/menu-packages')
      .send({ name: prefix })
      .expect(201);
    for (const ref of [{ roomTypeId: room.body.id }, { menuPackageId: menu.body.id }]) {
      const price = await call('NV-LT', 'post', '/prices/service-prices')
        .send({
          ...ref,
          unitPrice: 100,
          currencyCode: 'USD',
          pricingUnit: 'UNIT',
          validFrom: '2026-01-01',
          validTo: '2027-12-31',
        })
        .expect(201);
      priceIds.push(price.body.id);
    }
  });
  afterAll(async () => {
    try {
      for (const id of priceIds)
        await call('NV-LT', 'post', '/prices/service-prices/' + id + '/deactivate').expect(200);
      // Ngừng dùng NCC bị giới hạn theo bộ phận: NCC lưu trú dùng NV-LT, NCC ăn uống dùng NV-NH.
      await call('NV-LT', 'post', '/suppliers/' + supplierIds[0] + '/deactivate').expect(200);
      await call('NV-NH', 'post', '/suppliers/' + supplierIds[1] + '/deactivate').expect(200);
    } finally {
      await ctx?.database.close();
    }
  });
  it('Seller sees both departments and complete scoped pagination counts', async () => {
    const result = await call('SALE-01', 'get', '/prices/repository')
      .query({ search: prefix, pageSize: 1 })
      .expect(200);
    expect(result.body.meta).toMatchObject({ total: 2, totalPages: 2 });
    const second = await call('SALE-01', 'get', '/prices/repository')
      .query({ search: prefix, pageSize: 1, page: 2 })
      .expect(200);
    expect([result.body.data[0].serviceCategory, second.body.data[0].serviceCategory].sort()).toEqual([
      'ACCOMMODATION',
      'DINING',
    ]);
  });
  it('Lưu trú sees only accommodation; tampering category or supplier cannot expose Dining', async () => {
    const result = await call('NV-LT', 'get', '/prices/repository').query({ search: prefix }).expect(200);
    expect(result.body.meta.total).toBe(1);
    expect(result.body.data[0].serviceCategory).toBe('ACCOMMODATION');
    for (const filter of [{ serviceCategory: 'DINING' }, { supplierId: supplierIds[1] }]) {
      const denied = await call('NV-LT', 'get', '/prices/repository')
        .query({ search: prefix, ...filter })
        .expect(200);
      expect(denied.body).toMatchObject({ data: [], meta: { total: 0 } });
    }
  });
  it('Nhà hàng–Cảnh điểm sees Dining and cannot access accommodation', async () => {
    const result = await call('NV-NH', 'get', '/prices/repository').query({ search: prefix }).expect(200);
    expect(result.body.meta.total).toBe(1);
    expect(result.body.data[0].serviceCategory).toBe('DINING');
  });
});
