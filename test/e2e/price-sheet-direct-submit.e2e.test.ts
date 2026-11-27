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
 * Gửi thẳng bảng giá (0050): mặc định Nhân viên giá có `price_sheet.submit_direct` → gửi là có hiệu lực.
 * Quản trị bớt quyền đó → bảng giá vào hàng đợi, Quản lý cùng bộ phận duyệt.
 */
describe('Price sheets: direct submit by default, approval when the right is revoked', () => {
  let ctx: E2EContext;
  const tokens: Record<string, string> = {};
  const prefix = `PDS-${uniqueSuffix()}`;
  const ids: { supplierId?: number; hotelId?: number; roomId?: number; contractId?: number } = {};
  const seasonIds: number[] = [];
  const sheetIds: number[] = [];
  const from = addDays(-1),
    to = addDays(30);
  let restore: (() => Promise<void>) | undefined;
  const call = (method: 'get' | 'post' | 'put', path: string, role = 'NV-LT') =>
    request(ctx.app)[method](`/api/v1${path}`).set('authorization', `Bearer ${tokens[role]}`);

  /** Bảng giá đủ ô cho một mùa mới của cùng HĐ. */
  const filledSheet = async () => {
    const season = await call('post', '/catalog/seasons', 'QL-LT')
      .send({
        code: `DS_${uniqueSuffix().slice(-8)}`,
        name: `${prefix} ${seasonIds.length}`,
        startDate: from,
        endDate: to,
      })
      .expect(201);
    seasonIds.push(season.body.id);
    const sheet = await call('post', '/price-sheets')
      .send({ supplierId: ids.supplierId, contractId: ids.contractId, seasonId: season.body.id })
      .expect(201);
    sheetIds.push(sheet.body.id);
    const detail = await call('get', `/price-sheets/${sheet.body.id}`).expect(200);
    await call('put', `/price-sheets/${sheet.body.id}/cells`)
      .send({
        patches: detail.body.segments.map((s: { id: number }) => ({
          serviceItemId: ids.roomId,
          marketSegmentId: s.id,
          commonPrice: 120,
        })),
      })
      .expect(200);
    return sheet.body.id as number;
  };

  beforeAll(async () => {
    ctx = createE2EContext();
    for (const role of ['NV-LT', 'QL-LT']) tokens[role] = await login(ctx.app, role);
    const countries = await call('get', '/catalog/countries').query({ search: 'VN' }).expect(200);
    const countryId = countries.body.data.find((r: { code: string }) => r.code === 'VN').id;
    const supplier = await call('post', '/suppliers')
      .send({ code: prefix, name: `${prefix} Hotel`, serviceCategory: 'ACCOMMODATION', countryId })
      .expect(201);
    ids.supplierId = supplier.body.id;
    const hotel = await call('post', `/suppliers/${ids.supplierId}/hotels`)
      .send({ name: `${prefix} Hotel` })
      .expect(201);
    ids.hotelId = hotel.body.id;
    const room = await call('post', `/hotels/${ids.hotelId}/room-types`)
      .send({ name: 'Deluxe', maxOccupancy: 2 })
      .expect(201);
    ids.roomId = room.body.id;
    const contract = await call('post', '/prices/contracts')
      .send({ supplierId: ids.supplierId, contractNumber: prefix, validFrom: from, validTo: to })
      .expect(201);
    ids.contractId = contract.body.id;
  });

  afterAll(async () => {
    try {
      await restore?.();
      if (ctx)
        await withTransaction(ctx.database.db, 1, async (trx) => {
          if (ids.contractId)
            await trx.deleteFrom('servicePrice').where('priceContractId', '=', ids.contractId).execute();
          if (sheetIds.length) {
            await trx.deleteFrom('priceSheetCell').where('priceSheetId', 'in', sheetIds).execute();
            await trx.deleteFrom('priceSheetApprovalHistory').where('priceSheetId', 'in', sheetIds).execute();
            await trx.deleteFrom('priceSheet').where('id', 'in', sheetIds).execute();
          }
          if (ids.contractId)
            await trx.deleteFrom('priceContract').where('id', '=', ids.contractId).execute();
          if (ids.roomId) await trx.deleteFrom('roomType').where('id', '=', ids.roomId).execute();
          if (ids.hotelId) await trx.deleteFrom('hotel').where('id', '=', ids.hotelId).execute();
          if (ids.supplierId) await trx.deleteFrom('supplier').where('id', '=', ids.supplierId).execute();
          if (seasonIds.length) await trx.deleteFrom('season').where('id', 'in', seasonIds).execute();
        });
    } finally {
      await ctx?.database.close();
    }
  });

  it('a price staffer submits straight through by default', async () => {
    const me = await call('get', '/auth/me').expect(200);
    expect(me.body.permissions).toContain('price_sheet.submit_direct');
    const id = await filledSheet();
    const sent = await call('post', `/price-sheets/${id}/submit`).expect(200);
    expect(sent.body).toMatchObject({ status: 'APPROVED', effectiveFrom: from, effectiveTo: to });
    const queue = await call('get', '/approvals', 'QL-LT').expect(200);
    expect(queue.body.map((r: { sheet: { id: number } }) => r.sheet.id)).not.toContain(id);
    const history = await call('get', `/price-sheets/${id}/history`).expect(200);
    // Mới nhất trước: vẫn ghi "đã gửi" rồi "đã duyệt" để lịch sử đọc được cả hai bước.
    expect(history.body.slice(0, 2).map((h: { action: string }) => h.action)).toEqual([
      'approved',
      'submitted',
    ]);
  });

  it('without submit_direct the sheet waits for the department manager', async () => {
    restore = await revokePermission(ctx.app, 'NV-LT', 'price_sheet.submit_direct');
    const id = await filledSheet();
    const sent = await call('post', `/price-sheets/${id}/submit`).expect(200);
    expect(sent.body.status).toBe('PENDING');
    const queue = await call('get', '/approvals', 'QL-LT').expect(200);
    expect(queue.body.map((r: { sheet: { id: number } }) => r.sheet.id)).toContain(id);
    const approved = await call('post', `/approvals/${id}/approve`, 'QL-LT')
      .send({ effectiveFrom: from, effectiveTo: to })
      .expect(200);
    expect(approved.body.status).toBe('APPROVED');
  });
});
