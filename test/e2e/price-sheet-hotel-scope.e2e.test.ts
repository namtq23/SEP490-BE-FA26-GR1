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
 * FE coi NCC lưu trú = 1 khách sạn (dùng khách sạn đầu, sắp theo tên — xem FE hotel.api.ts#firstHotel),
 * nhưng BE/DB cho NCC có N khách sạn. Trước khi sửa, countServiceItems/listServiceItems đếm cả hạng
 * phòng của MỌI khách sạn của NCC, nên bảng giá của NCC có 2 khách sạn luôn báo thiếu ô dù đã điền hết
 * các hạng phòng FE hiển thị (khách sạn đầu) — không bao giờ gửi duyệt được.
 */
describe('Price sheets: hotel scope matches supplier’s first hotel (not every hotel)', () => {
  let ctx: E2EContext;
  const tokens: Record<string, string> = {};
  const prefix = `HSC-${uniqueSuffix()}`;
  let supplierId: number;
  let hotelAId: number, hotelBId: number;
  let roomAId: number, roomBId: number;
  let contractId: number;
  let sheetId: number;
  let seasonId: number;
  let segments: number[];
  const from = addDays(-1),
    to = addDays(30);
  const call = (method: 'get' | 'post' | 'put', path: string, role = 'NV-LT') =>
    request(ctx.app)[method](`/api/v1${path}`).set('authorization', `Bearer ${tokens[role]}`);

  // Luồng chờ duyệt: nhân viên không có quyền gửi thẳng (mặc định có, xem 0050).
  const restores: (() => Promise<void>)[] = [];

  beforeAll(async () => {
    ctx = createE2EContext();
    restores.push(await revokePermission(ctx.app, 'NV-LT', 'price_sheet.submit_direct'));
    for (const role of ['NV-LT', 'QL-LT']) tokens[role] = await login(ctx.app, role);
    const countries = await call('get', '/catalog/countries').query({ search: 'VN' }).expect(200);
    const countryId = countries.body.data.find((r: { code: string }) => r.code === 'VN').id;
    const season = await call('post', '/catalog/seasons', 'QL-LT')
      .send({ code: `HS_${uniqueSuffix().slice(-8)}`, name: prefix, startDate: from, endDate: to })
      .expect(201);
    seasonId = season.body.id;
    const supplier = await call('post', '/suppliers')
      .send({ code: prefix, name: `${prefix} Group`, serviceCategory: 'ACCOMMODATION', countryId })
      .expect(201);
    supplierId = supplier.body.id;
    // NCC này có 2 khách sạn — "A" đứng trước "B" theo tên, nên FE coi "A" là khách sạn của NCC.
    const hotelA = await call('post', `/suppliers/${supplierId}/hotels`)
      .send({ name: `${prefix} Hotel A` })
      .expect(201);
    hotelAId = hotelA.body.id;
    const hotelB = await call('post', `/suppliers/${supplierId}/hotels`)
      .send({ name: `${prefix} Hotel B` })
      .expect(201);
    hotelBId = hotelB.body.id;
    const roomA = await call('post', `/hotels/${hotelAId}/room-types`)
      .send({ name: 'Deluxe A', maxOccupancy: 2 })
      .expect(201);
    roomAId = roomA.body.id;
    const roomB = await call('post', `/hotels/${hotelBId}/room-types`)
      .send({ name: 'Deluxe B', maxOccupancy: 2 })
      .expect(201);
    roomBId = roomB.body.id;
    const contract = await call('post', '/prices/contracts')
      .send({ supplierId, contractNumber: prefix, validFrom: from, validTo: to })
      .expect(201);
    contractId = contract.body.id;
    const sheet = await call('post', '/price-sheets').send({ supplierId, contractId, seasonId }).expect(201);
    sheetId = sheet.body.id;
    const detail = await call('get', `/price-sheets/${sheetId}`).expect(200);
    segments = detail.body.segments.map((s: { id: number }) => s.id);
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
          if (roomAId || roomBId)
            await trx.deleteFrom('roomType').where('id', 'in', [roomAId, roomBId].filter(Boolean)).execute();
          if (hotelAId || hotelBId)
            await trx.deleteFrom('hotel').where('id', 'in', [hotelAId, hotelBId].filter(Boolean)).execute();
          if (supplierId) await trx.deleteFrom('supplier').where('id', '=', supplierId).execute();
          if (seasonId) await trx.deleteFrom('season').where('id', '=', seasonId).execute();
        });
    } finally {
      await ctx?.database.close();
    }
  });

  it('only requires prices for the first hotel’s room type, ignoring other hotels of the same supplier', async () => {
    const detail = await call('get', `/price-sheets/${sheetId}`).expect(200);
    expect(detail.body.items.map((i: { id: number }) => i.id)).toEqual([roomAId]);
    const list = await call('get', '/price-sheets').query({ supplierId }).expect(200);
    expect(list.body.data[0].progress).toMatchObject({ filled: 0, total: segments.length });

    await call('put', `/price-sheets/${sheetId}/cells`)
      .send({
        patches: segments.map((segmentId) => ({
          serviceItemId: roomAId,
          marketSegmentId: segmentId,
          commonPrice: 100,
        })),
      })
      .expect(200);

    const filled = await call('get', '/price-sheets').query({ supplierId }).expect(200);
    expect(filled.body.data[0].progress).toMatchObject({ filled: segments.length, total: segments.length });
    await call('post', `/price-sheets/${sheetId}/submit`).expect(200);
  });
});
