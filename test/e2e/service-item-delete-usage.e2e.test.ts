import request from 'supertest';
import { afterAll, beforeAll, describe, it } from 'vitest';
import { withTransaction } from '../../src/db/transaction.js';
import { createE2EContext, login, uniqueSuffix, type E2EContext } from './setup.js';

/**
 * BE-ACC-11/BE-TRN-xx/BE-ATT-xx/BE-DIN-xx/BE-VISA-xx: xoá hạng phòng / tuyến xe / loại vé /
 * gói menu / dịch vụ visa khi chưa có giá, chưa dùng đều phải đếm `tour_group_service` (bảng
 * chỉ có ở DB 57 bảng). Trước khi sửa, đếm này ném lỗi 500 "relation does not exist" vì Postgres
 * phân giải tên bảng ở mọi nhánh CASE kể cả khi `to_regclass` xác nhận bảng không tồn tại. Test
 * này chốt cả 5 endpoint xoá trả 204 (không 500) trên DB của 00_init.sql (không có bảng này).
 */
describe('Xoá dịch vụ của NCC không còn ném 500 do thiếu bảng tour_group_service', () => {
  let ctx: E2EContext;
  const tokens: Record<string, string> = {};
  const prefix = `SVC-DEL-${uniqueSuffix()}`;
  const supplierIds: number[] = [];
  let hotelId: number;
  let roomTypeId: number;
  let vehicleRouteId: number;
  let attractionId: number;
  let ticketTypeId: number;
  let restaurantId: number;
  let menuPackageId: number;
  let visaServiceId: number;
  let countryId: number;

  const call = (method: 'get' | 'post', path: string, role: string) =>
    request(ctx.app)[method](`/api/v1${path}`).set('authorization', `Bearer ${tokens[role]}`);
  const del = (path: string, role: string) =>
    request(ctx.app).delete(`/api/v1${path}`).set('authorization', `Bearer ${tokens[role]}`);

  beforeAll(async () => {
    ctx = createE2EContext();
    for (const role of ['NV-LT', 'NV-NH', 'NV-XV'] as const) tokens[role] = await login(ctx.app, role);
    const countries = await call('get', '/catalog/countries', 'NV-LT').query({ search: 'VN' }).expect(200);
    countryId = countries.body.data.find((r: { code: string }) => r.code === 'VN').id;

    const supplier = async (serviceCategory: string, role: string) => {
      const res = await call('post', '/suppliers', role)
        .send({ code: `${prefix}-${serviceCategory}`, name: `${prefix} ${serviceCategory}`, serviceCategory, countryId })
        .expect(201);
      supplierIds.push(res.body.id);
      return res.body.id as number;
    };

    const accSupplierId = await supplier('ACCOMMODATION', 'NV-LT');
    const hotel = await call('post', `/suppliers/${accSupplierId}/hotels`, 'NV-LT')
      .send({ name: `${prefix} Hotel` })
      .expect(201);
    hotelId = hotel.body.id;
    const roomType = await call('post', `/hotels/${hotelId}/room-types`, 'NV-LT')
      .send({ name: `${prefix} Room`, maxOccupancy: 2 })
      .expect(201);
    roomTypeId = roomType.body.id;

    const transportSupplierId = await supplier('TRANSPORT', 'NV-XV');
    const route = await call('post', `/suppliers/${transportSupplierId}/vehicle-routes`, 'NV-XV')
      .send({ name: `${prefix} Route`, origin: 'A', destination: 'B' })
      .expect(201);
    vehicleRouteId = route.body.id;

    const attractionSupplierId = await supplier('ATTRACTION', 'NV-NH');
    const attraction = await call('post', `/suppliers/${attractionSupplierId}/attractions`, 'NV-NH')
      .send({ name: `${prefix} Attraction` })
      .expect(201);
    attractionId = attraction.body.id;
    const ticketType = await call('post', `/attractions/${attractionId}/ticket-types`, 'NV-NH')
      .send({ name: `${prefix} Ticket` })
      .expect(201);
    ticketTypeId = ticketType.body.id;

    const diningSupplierId = await supplier('DINING', 'NV-NH');
    const restaurant = await call('post', `/suppliers/${diningSupplierId}/restaurants`, 'NV-NH')
      .send({ name: `${prefix} Restaurant` })
      .expect(201);
    restaurantId = restaurant.body.id;
    const menuPackage = await call('post', `/restaurants/${restaurantId}/menu-packages`, 'NV-NH')
      .send({ name: `${prefix} Menu` })
      .expect(201);
    menuPackageId = menuPackage.body.id;

    const visaSupplierId = await supplier('VISA', 'NV-XV');
    const visaTypes = await call('get', '/visa-types', 'NV-XV').expect(200);
    const visaTypeId = visaTypes.body[0].id;
    const visaService = await call('post', `/suppliers/${visaSupplierId}/visa-services`, 'NV-XV')
      .send({ visaTypeId, name: `${prefix} Visa` })
      .expect(201);
    visaServiceId = visaService.body.id;
  });

  afterAll(async () => {
    try {
      if (ctx)
        await withTransaction(ctx.database.db, 1, async (trx) => {
          if (roomTypeId) await trx.deleteFrom('roomType').where('id', '=', roomTypeId).execute();
          if (hotelId) await trx.deleteFrom('hotel').where('id', '=', hotelId).execute();
          if (vehicleRouteId) await trx.deleteFrom('vehicleRoute').where('id', '=', vehicleRouteId).execute();
          if (ticketTypeId) await trx.deleteFrom('ticketType').where('id', '=', ticketTypeId).execute();
          if (attractionId) await trx.deleteFrom('attraction').where('id', '=', attractionId).execute();
          if (menuPackageId) await trx.deleteFrom('menuPackage').where('id', '=', menuPackageId).execute();
          if (restaurantId) await trx.deleteFrom('restaurant').where('id', '=', restaurantId).execute();
          if (visaServiceId) await trx.deleteFrom('visaService').where('id', '=', visaServiceId).execute();
          if (supplierIds.length) await trx.deleteFrom('supplier').where('id', 'in', supplierIds).execute();
        });
    } finally {
      await ctx?.database.close();
    }
  });

  it('xoá hạng phòng chưa có giá / chưa dùng trả 204', async () => {
    await del(`/room-types/${roomTypeId}`, 'NV-LT').expect(204);
    roomTypeId = 0;
  });

  it('xoá tuyến xe chưa có giá / chưa dùng trả 204', async () => {
    await del(`/vehicle-routes/${vehicleRouteId}`, 'NV-XV').expect(204);
    vehicleRouteId = 0;
  });

  it('xoá loại vé chưa có giá / chưa dùng trả 204', async () => {
    await del(`/ticket-types/${ticketTypeId}`, 'NV-NH').expect(204);
    ticketTypeId = 0;
  });

  it('xoá gói menu chưa có giá / chưa dùng trả 204', async () => {
    await del(`/menu-packages/${menuPackageId}`, 'NV-NH').expect(204);
    menuPackageId = 0;
  });

  it('xoá dịch vụ visa chưa có giá / chưa dùng trả 204', async () => {
    await del(`/visa-services/${visaServiceId}`, 'NV-XV').expect(204);
    visaServiceId = 0;
  });
});
