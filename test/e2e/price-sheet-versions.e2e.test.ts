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

/** UC-K03 — lịch sử phiên bản bảng giá theo NCC và liên kết Kho giá → bảng giá. */
describe('UC-K03 price sheet versions by supplier', () => {
  let ctx: E2EContext;
  const tokens: Record<string, string> = {};
  const prefix = `K03-${uniqueSuffix()}`;
  let supplierId: number, hotelId: number, roomId: number, contractId: number, seasonId: number;
  const sheets: number[] = [];
  const from = addDays(-1),
    to = addDays(60);
  const call = (method: 'get' | 'post' | 'put', path: string, role = 'NV-LT') =>
    request(ctx.app)[method](`/api/v1${path}`).set('authorization', `Bearer ${tokens[role]}`);
  const fill = async (sheetId: number, price: number) => {
    const detail = await call('get', `/price-sheets/${sheetId}`).expect(200);
    const patches = detail.body.segments.map((s: { id: number }) => ({
      serviceItemId: roomId,
      marketSegmentId: s.id,
      commonPrice: price,
    }));
    await call('put', `/price-sheets/${sheetId}/cells`).send({ patches }).expect(200);
    await call('post', `/price-sheets/${sheetId}/submit`).expect(200);
    await call('post', `/approvals/${sheetId}/approve`, 'QL-LT')
      .send({ effectiveFrom: from, effectiveTo: to })
      .expect(200);
  };
  const versions = (role: string, id = supplierId) =>
    call('get', `/price-sheets/suppliers/${id}/versions`, role);

  // Luồng chờ duyệt: nhân viên không có quyền gửi thẳng (mặc định có, xem 0050).
  const restores: (() => Promise<void>)[] = [];

  beforeAll(async () => {
    ctx = createE2EContext();
    restores.push(await revokePermission(ctx.app, 'NV-LT', 'price_sheet.submit_direct'));
    for (const role of ['NV-LT', 'QL-LT', 'NV-NH', 'SALE-01', 'QT-ADMIN'])
      tokens[role] = await login(ctx.app, role);
    const countries = await call('get', '/catalog/countries').query({ search: 'VN' }).expect(200);
    const countryId = countries.body.data.find((r: { code: string }) => r.code === 'VN').id;
    const season = await call('post', '/catalog/seasons', 'QT-ADMIN')
      .send({ code: `K3_${uniqueSuffix().slice(-8)}`, name: prefix, startDate: from, endDate: to })
      .expect(201);
    seasonId = season.body.id;
    const supplier = await call('post', '/suppliers')
      .send({ code: prefix, name: `${prefix} Hotel`, serviceCategory: 'ACCOMMODATION', countryId })
      .expect(201);
    supplierId = supplier.body.id;
    hotelId = (await call('post', `/suppliers/${supplierId}/hotels`).send({ name: prefix }).expect(201)).body
      .id;
    roomId = (
      await call('post', `/hotels/${hotelId}/room-types`)
        .send({ name: 'Deluxe', maxOccupancy: 2 })
        .expect(201)
    ).body.id;
    contractId = (
      await call('post', '/prices/contracts')
        .send({ supplierId, contractNumber: prefix, validFrom: from, validTo: to })
        .expect(201)
    ).body.id;
    const sheet = await call('post', '/price-sheets').send({ supplierId, contractId, seasonId }).expect(201);
    sheets.push(sheet.body.id);
    await fill(sheets[0]!, 1_000_000);
    const next = await call('post', `/price-sheets/${sheets[0]}/new-version`).expect(201);
    sheets.push(next.body.id);
    await fill(sheets[1]!, 1_100_000);
    // Bản nháp v3: chỉ bộ phận giá thấy.
    sheets.push((await call('post', `/price-sheets/${sheets[1]}/new-version`).expect(201)).body.id);
  });

  afterAll(async () => {
    try {
      for (const restore of restores) await restore();
      if (ctx && supplierId)
        await withTransaction(ctx.database.db, 1, async (trx) => {
          await trx.deleteFrom('servicePrice').where('priceContractId', '=', contractId).execute();
          const ids = (
            await trx.selectFrom('priceSheet').select('id').where('supplierId', '=', supplierId).execute()
          ).map((s) => s.id);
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
          if (contractId) await trx.deleteFrom('priceContract').where('id', '=', contractId).execute();
          if (roomId) await trx.deleteFrom('roomType').where('id', '=', roomId).execute();
          if (hotelId) await trx.deleteFrom('hotel').where('id', '=', hotelId).execute();
          await trx.deleteFrom('supplier').where('id', '=', supplierId).execute();
          if (seasonId) await trx.deleteFrom('season').where('id', '=', seasonId).execute();
        });
    } finally {
      await ctx?.database.close();
    }
  });

  it('pricing staff see every version, newest first, with superseded and approver', async () => {
    const res = await versions('NV-LT').expect(200);
    expect(res.body.map((v: { sheetId: number }) => v.sheetId)).toEqual([sheets[2], sheets[1], sheets[0]]);
    const [draft, current, old] = res.body;
    expect(draft).toMatchObject({ version: 3, status: 'DRAFT', approvedBy: null, superseded: false });
    expect(current).toMatchObject({
      version: 2,
      status: 'APPROVED',
      seasonName: prefix,
      contractCode: prefix,
      addendumLabel: null,
      superseded: false,
    });
    expect(current.approvedByName).toEqual(expect.any(String));
    expect(current.approvedAt).toEqual(expect.any(String));
    expect(old).toMatchObject({ version: 1, superseded: true });
  });

  it('Sale sees only approved versions', async () => {
    const res = await versions('SALE-01').expect(200);
    expect(res.body.map((v: { version: number }) => v.version)).toEqual([2, 1]);
  });

  it('other departments cannot read the supplier history; unknown supplier is 404', async () => {
    await versions('NV-NH').expect(403);
    await versions('NV-LT', 999_999_999).expect(404);
  });

  it('Kho giá rows link to the approved sheet that produced them', async () => {
    const res = await call('get', '/prices/repository', 'SALE-01')
      .query({ supplierId, date: addDays(0), pageSize: 100 })
      .expect(200);
    expect(res.body.data.length).toBeGreaterThan(0);
    for (const row of res.body.data) expect(row).toMatchObject({ priceSheetId: sheets[1], sheetVersion: 2 });
  });
});
