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

/**
 * Mục dịch vụ đã ngừng bán (is_active = false) không phải nhập giá. Trước khi sửa, itemsBase / listServiceItems
 * và các câu đếm "đã nhập" không lọc is_active: khách sạn có một hạng phòng ngừng bán luôn báo thiếu ô
 * ("Còn N ô chưa có giá") và không gửi duyệt được; ô cũ của hạng đó lại bị đếm vào "đã nhập".
 */
describe('Price sheets: discontinued service items are not required', () => {
  let ctx: E2EContext;
  const tokens: Record<string, string> = {};
  const prefix = `INA-${uniqueSuffix()}`;
  let supplierId: number;
  let hotelId: number;
  let roomAId: number, roomBId: number;
  let contractId: number;
  let sheetId: number;
  let seasonId: number;
  let segments: number[];
  const from = addDays(-1),
    to = addDays(30);
  const call = (method: 'get' | 'post' | 'put', path: string, role = 'NV-LT') =>
    request(ctx.app)[method](`/api/v1${path}`).set('authorization', `Bearer ${tokens[role]}`);
  const restores: (() => Promise<void>)[] = [];

  beforeAll(async () => {
    ctx = createE2EContext();
    // Gửi duyệt vào hàng đợi (không tự duyệt) để kiểm cả tiến độ ở hàng đợi của Quản lý.
    restores.push(await revokePermission(ctx.app, 'NV-LT', 'price_sheet.submit_direct'));
    for (const role of ['NV-LT', 'QL-LT']) tokens[role] = await login(ctx.app, role);
    const countries = await call('get', '/catalog/countries').query({ search: 'VN' }).expect(200);
    const countryId = countries.body.data.find((r: { code: string }) => r.code === 'VN').id;
    const season = await call('post', '/catalog/seasons', 'QL-LT')
      .send({ code: `IN_${uniqueSuffix().slice(-8)}`, name: prefix, startDate: from, endDate: to })
      .expect(201);
    seasonId = season.body.id;
    const supplier = await call('post', '/suppliers')
      .send({ code: prefix, name: `${prefix} Hotel`, serviceCategory: 'ACCOMMODATION', countryId })
      .expect(201);
    supplierId = supplier.body.id;
    const hotel = await call('post', `/suppliers/${supplierId}/hotels`)
      .send({ name: `${prefix} Hotel` })
      .expect(201);
    hotelId = hotel.body.id;
    roomAId = (
      await call('post', `/hotels/${hotelId}/room-types`)
        .send({ name: 'Deluxe', maxOccupancy: 2 })
        .expect(201)
    ).body.id;
    roomBId = (
      await call('post', `/hotels/${hotelId}/room-types`)
        .send({ name: 'Bungalow', maxOccupancy: 2 })
        .expect(201)
    ).body.id;
    const contract = await call('post', '/prices/contracts')
      .send({ supplierId, contractNumber: prefix, validFrom: from, validTo: to })
      .expect(201);
    contractId = contract.body.id;
    sheetId = (await call('post', '/price-sheets').send({ supplierId, contractId, seasonId }).expect(201))
      .body.id;
    segments = (await call('get', `/price-sheets/${sheetId}`).expect(200)).body.segments.map(
      (s: { id: number }) => s.id,
    );
  });

  afterAll(async () => {
    try {
      for (const restore of restores) await restore();
      if (ctx)
        await withTransaction(ctx.database.db, 1, async (trx) => {
          if (sheetId) {
            await trx.deleteFrom('priceSheetCell').where('priceSheetId', '=', sheetId).execute();
            await trx.deleteFrom('priceSheetApprovalHistory').where('priceSheetId', '=', sheetId).execute();
            await trx.deleteFrom('priceSheet').where('id', '=', sheetId).execute();
          }
          if (contractId) await trx.deleteFrom('priceContract').where('id', '=', contractId).execute();
          const rooms = [roomAId, roomBId].filter(Boolean);
          if (rooms.length) await trx.deleteFrom('roomType').where('id', 'in', rooms).execute();
          if (hotelId) await trx.deleteFrom('hotel').where('id', '=', hotelId).execute();
          if (supplierId) await trx.deleteFrom('supplier').where('id', '=', supplierId).execute();
          if (seasonId) await trx.deleteFrom('season').where('id', '=', seasonId).execute();
        });
    } finally {
      await ctx?.database.close();
    }
  });

  it('drops a discontinued room type from items, progress and the submit check', async () => {
    // Đủ giá hạng A; hạng B mới có 1 ô thì ngừng bán.
    await call('put', `/price-sheets/${sheetId}/cells`)
      .send({
        patches: [
          ...segments.map((marketSegmentId) => ({
            serviceItemId: roomAId,
            marketSegmentId,
            commonPrice: 100,
          })),
          { serviceItemId: roomBId, marketSegmentId: segments[0], commonPrice: 80 },
        ],
      })
      .expect(200);
    await call('post', `/suppliers/service-items/hotel/${roomBId}/deactivate`).expect(200);

    const detail = await call('get', `/price-sheets/${sheetId}`).expect(200);
    expect(detail.body.items.map((i: { id: number }) => i.id)).toEqual([roomAId]);
    const list = await call('get', '/price-sheets').query({ supplierId }).expect(200);
    expect(list.body.data[0].progress).toEqual({ filled: segments.length, total: segments.length });

    await call('post', `/price-sheets/${sheetId}/submit`).expect(200);

    const queue = await call('get', '/approvals', 'QL-LT').expect(200);
    const row = queue.body.find((r: { sheet: { id: number } }) => r.sheet.id === sheetId);
    expect(row.progress).toEqual({ filled: segments.length, total: segments.length });
  });
});
