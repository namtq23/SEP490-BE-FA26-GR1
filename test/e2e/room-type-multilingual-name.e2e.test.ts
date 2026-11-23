import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { withTransaction } from '../../src/db/transaction.js';
import { createE2EContext, login, uniqueSuffix, type E2EContext } from './setup.js';

/**
 * Migration 0024 đã thêm cột name_en/name_zh cho room_type, nhưng API chưa khai báo/trả — FE
 * phải khoá ô "Tên tiếng Anh"/"Tên tiếng Trung" khi thêm hạng phòng (issue #92). Test này chốt
 * API create/update/get/list hạng phòng đã nhận và trả đúng 2 cột này.
 */
describe('Room types: nameEn/nameZh (issue #92)', () => {
  let ctx: E2EContext;
  const tokens: Record<string, string> = {};
  const prefix = `RTN-${uniqueSuffix()}`;
  let supplierId: number;
  let hotelId: number;
  let roomTypeId: number;

  const call = (method: 'get' | 'post' | 'patch', path: string, role = 'NV-LT') =>
    request(ctx.app)[method](`/api/v1${path}`).set('authorization', `Bearer ${tokens[role]}`);

  beforeAll(async () => {
    ctx = createE2EContext();
    tokens['NV-LT'] = await login(ctx.app, 'NV-LT');
    const countries = await call('get', '/catalog/countries').query({ search: 'VN' }).expect(200);
    const countryId = countries.body.data.find((r: { code: string }) => r.code === 'VN').id;
    const supplier = await call('post', '/suppliers')
      .send({ code: prefix, name: `${prefix} Group`, serviceCategory: 'ACCOMMODATION', countryId })
      .expect(201);
    supplierId = supplier.body.id;
    const hotel = await call('post', `/suppliers/${supplierId}/hotels`).send({ name: `${prefix} Hotel` }).expect(201);
    hotelId = hotel.body.id;
  });

  afterAll(async () => {
    try {
      if (ctx)
        await withTransaction(ctx.database.db, 1, async (trx) => {
          if (roomTypeId) await trx.deleteFrom('roomType').where('id', '=', roomTypeId).execute();
          if (hotelId) await trx.deleteFrom('hotel').where('id', '=', hotelId).execute();
          if (supplierId) await trx.deleteFrom('supplier').where('id', '=', supplierId).execute();
        });
    } finally {
      await ctx?.database.close();
    }
  });

  it('persists and returns nameEn/nameZh on create, get and list', async () => {
    const created = await call('post', `/hotels/${hotelId}/room-types`)
      .send({ name: 'Phòng Hướng Biển', nameEn: 'Phong Huong Bien', maxOccupancy: 2 })
      .expect(201);
    roomTypeId = created.body.id;
    expect(created.body.nameEn).toBe('Phong Huong Bien');
    expect(created.body.nameZh).toBeNull();

    const list = await call('get', `/hotels/${hotelId}/room-types`).expect(200);
    expect(list.body.find((r: { id: number }) => r.id === roomTypeId).nameEn).toBe('Phong Huong Bien');

    const detail = await call('get', `/room-types/${roomTypeId}`).expect(200);
    expect(detail.body.nameEn).toBe('Phong Huong Bien');
    expect(detail.body.nameZh).toBeNull();
  });

  it('updates nameZh independently of other fields', async () => {
    const updated = await call('patch', `/room-types/${roomTypeId}`).send({ nameZh: '海景房' }).expect(200);
    expect(updated.body.nameZh).toBe('海景房');
    expect(updated.body.nameEn).toBe('Phong Huong Bien');
  });
});
