import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { withTransaction } from '../../src/db/transaction.js';
import { createE2EContext, login, uniqueSuffix, type E2EContext } from './setup.js';

/**
 * Sale phụ trách mã khách (0056, specs/truong-bp-sale §6): Trưởng BP Thị trường (TBPS-01) gán / chuyển,
 * Sale không tự gán được; chuyển giao bắt buộc lý do, ghi lịch sử, chia sẻ báo giá còn mở cho sale mới.
 */
describe('E2E: partner owner assignment', () => {
  let ctx: E2EContext;
  const sfx = uniqueSuffix();
  const tokens: Record<string, string> = {};
  const ids = { sale1: 0, sale2: 0, pricer: 0, partner: 0, head: 0, own: 0 };
  /** Đối tác demo có báo giá còn mở — mượn để kiểm tra quyền sau chuyển giao, trả lại owner cũ sau test. */
  let borrowed: {
    id: number;
    partnerId: number;
    ownerUserId: number | null;
    quotationNumber: string;
    createdBy: number;
  } | null = null;
  const as = (who: string) => (r: request.Test) => r.set('authorization', `Bearer ${tokens[who]}`);
  const api = () => request(ctx.app);
  /** Mã khách SALE-02 đang phụ trách trước test chuyển hàng loạt — trả lại sau test. */
  let sale2Partners: number[] = [];
  const owner = (id: number) => `/api/v1/partners/${id}/owner`;

  beforeAll(async () => {
    ctx = createE2EContext();
    tokens.head = await login(ctx.app, 'TBPS-01');
    tokens.admin = await login(ctx.app, 'admin@bbk.local');
    tokens.sale1 = await login(ctx.app, 'SALE-01');
    tokens.sale2 = await login(ctx.app, 'SALE-02');
    tokens.pricer = await login(ctx.app, 'NV-LT');
    ids.sale1 = (await as('sale1')(api().get('/api/v1/auth/me')).expect(200)).body.id;
    ids.sale2 = (await as('sale2')(api().get('/api/v1/auth/me')).expect(200)).body.id;
    ids.pricer = (await as('pricer')(api().get('/api/v1/auth/me')).expect(200)).body.id;
    // Quản trị tạo → chưa phân công (sale tự tạo thì tự phụ trách, xem test riêng).
    const created = await as('admin')(api().post('/api/v1/partners'))
      .send({ code: `OWN-${sfx}`, name: `Owner ${sfx}` })
      .expect(201);
    ids.partner = created.body.id;
    expect(created.body.owner).toBeNull();

    const open = await ctx.database.db
      .selectFrom('quotation as q')
      .innerJoin('partnerAgent as p', 'p.id', 'q.partnerAgentId')
      .select(['q.id', 'p.id as partnerId', 'p.ownerUserId', 'q.quotationNumber', 'q.createdBy'])
      .where('q.status', 'in', ['DRAFT', 'READY', 'SENT'])
      .where('q.deletedAt', 'is', null)
      .where('q.createdBy', 'in', [ids.sale1, ids.sale2])
      .executeTakeFirst();
    borrowed = open ?? null;
  });

  afterAll(async () => {
    if (!ctx) return;
    await withTransaction(ctx.database.db, 1, async (trx) => {
      for (const id of [ids.partner, ids.own].filter(Boolean)) {
        await trx.deleteFrom('tourRequest').where('partnerAgentId', '=', id).execute();
        await trx.deleteFrom('partnerAgent').where('id', '=', id).execute();
      }
      if (sale2Partners.length)
        await trx
          .updateTable('partnerAgent')
          .set({ ownerUserId: ids.sale2 })
          .where('id', 'in', sale2Partners)
          .execute();
      if (borrowed) {
        await trx
          .updateTable('partnerAgent')
          .set({ ownerUserId: borrowed.ownerUserId })
          .where('id', '=', borrowed.partnerId)
          .execute();
        await trx
          .deleteFrom('quotationCollaborator')
          .where('quotationNumber', '=', borrowed.quotationNumber)
          .where('grantedBy', '=', ids.head)
          .execute();
      }
    });
    await ctx.database.close();
  });

  it('only the sales head assigns; a sale or price staff gets 403', async () => {
    await as('sale1')(api().put(owner(ids.partner)))
      .send({ userId: ids.sale1 })
      .expect(403);
    await as('pricer')(api().get(`/api/v1/partners/${ids.partner}/owner-history`)).expect(403);
    await as('sale1')(api().get('/api/v1/partners/owner/candidates')).expect(403);
    const candidates = await as('head')(api().get('/api/v1/partners/owner/candidates')).expect(200);
    const candidateIds = candidates.body.map((c: { id: number }) => c.id);
    expect(candidateIds).toEqual(expect.arrayContaining([ids.sale1, ids.sale2]));
    expect(candidateIds).not.toContain(ids.pricer);
  });

  it('first assignment needs no reason; target must be an active Sale', async () => {
    await as('head')(api().put(owner(ids.partner)))
      .send({ userId: ids.pricer })
      .expect(422);
    const res = await as('head')(api().put(owner(ids.partner)))
      .send({ userId: ids.sale1 })
      .expect(200);
    expect(res.body.owner).toMatchObject({ id: ids.sale1 });
    ids.head = (await as('head')(api().get('/api/v1/auth/me')).expect(200)).body.id;
  });

  it('transfer requires a reason, then records history newest first', async () => {
    await as('head')(api().put(owner(ids.partner)))
      .send({ userId: ids.sale2 })
      .expect(422);
    await as('head')(api().put(owner(ids.partner)))
      .send({ userId: ids.sale2, reason: 'Sale 01 nghỉ việc' })
      .expect(200);
    const hist = await as('head')(api().get(`/api/v1/partners/${ids.partner}/owner-history`)).expect(200);
    expect(hist.body).toHaveLength(2);
    expect(hist.body[0]).toMatchObject({
      fromUser: { id: ids.sale1 },
      toUser: { id: ids.sale2 },
      reason: 'Sale 01 nghỉ việc',
      actor: { id: ids.head },
    });
    expect(hist.body[1]).toMatchObject({ fromUser: null, toUser: { id: ids.sale1 }, reason: null });
    const notes = await as('sale2')(api().get('/api/v1/notifications')).query({ pageSize: 50 }).expect(200);
    expect(notes.body.data.map((n: { kind: string }) => n.kind)).toContain('partner_owner_assigned');
  });

  it('bulk transfer moves every partner of a sale back', async () => {
    sale2Partners = (
      await ctx.database.db
        .selectFrom('partnerAgent')
        .select('id')
        .where('ownerUserId', '=', ids.sale2)
        .where('id', '<>', ids.partner)
        .execute()
    ).map((p) => p.id);
    const res = await as('head')(api().post('/api/v1/partners/owner/bulk-transfer'))
      .send({ fromUserId: ids.sale2, toUserId: ids.sale1, reason: 'Trả lại' })
      .expect(200);
    expect(res.body.transferredCount).toBeGreaterThanOrEqual(1);
    const p = await as('head')(api().get(`/api/v1/partners/${ids.partner}`)).expect(200);
    expect(p.body.owner).toMatchObject({ id: ids.sale1 });
  });

  it('after a transfer the new owner sees the quotations of the old sale, who loses them; created_by stays', async () => {
    if (!borrowed) return; // DB test không có báo giá mở nào của SALE-01/02
    const target = borrowed.createdBy === ids.sale1 ? ids.sale2 : ids.sale1;
    const current = await ctx.database.db
      .selectFrom('partnerAgent')
      .select('ownerUserId')
      .where('id', '=', borrowed.partnerId)
      .executeTakeFirstOrThrow();
    // Đưa về người tạo trước (nếu cần) để lần chuyển sau chắc chắn là chuyển giao sang sale khác.
    if (current.ownerUserId !== borrowed.createdBy)
      await as('head')(api().put(owner(borrowed.partnerId)))
        .send({ userId: borrowed.createdBy, reason: 'Kiểm thử chuyển giao' })
        .expect(200);
    await as('head')(api().put(owner(borrowed.partnerId)))
      .send({ userId: target, reason: 'Kiểm thử chuyển giao' })
      .expect(200);
    // Quyền đi theo mã khách: sale mới thấy báo giá của sale cũ, sale cũ (người tạo) mất quyền.
    const target_ = target === ids.sale1 ? 'sale1' : 'sale2';
    const creator_ = target === ids.sale1 ? 'sale2' : 'sale1';
    await as(target_)(api().get(`/api/v1/quotations/${borrowed.id}`)).expect(200);
    await as(creator_)(api().get(`/api/v1/quotations/${borrowed.id}`)).expect(404);
    const q = await ctx.database.db
      .selectFrom('quotation')
      .select('createdBy')
      .where('quotationNumber', '=', borrowed.quotationNumber)
      .executeTakeFirstOrThrow();
    expect(q.createdBy).toBe(borrowed.createdBy);
  });

  it('a sale creating a partner owns it; other sales get 404 and cannot add tour requests', async () => {
    const res = await as('sale2')(api().post('/api/v1/partners'))
      .send({ code: `OWN2-${sfx}`, name: `Own ${sfx}` })
      .expect(201);
    ids.own = res.body.id;
    expect(res.body.owner).toMatchObject({ id: ids.sale2 });

    await as('sale1')(api().get(`/api/v1/partners/${ids.own}`)).expect(404);
    await as('sale1')(api().patch(`/api/v1/partners/${ids.own}`))
      .send({ name: 'x' })
      .expect(404);
    const list = await as('sale1')(api().get('/api/v1/partners'))
      .query({ search: sfx, pageSize: 100 })
      .expect(200);
    expect(list.body.data.map((p: { id: number }) => p.id)).not.toContain(ids.own);
    // owner=… trên query không mở rộng được phạm vi của sale.
    const forced = await as('sale1')(api().get('/api/v1/partners'))
      .query({ owner: String(ids.sale2), pageSize: 100 })
      .expect(200);
    expect(forced.body.data.every((p: { owner: { id: number } | null }) => p.owner?.id === ids.sale1)).toBe(
      true,
    );

    await as('sale1')(api().post('/api/v1/tour-requests'))
      .send({ partnerAgentId: ids.own, adultCount: 2 })
      .expect(403);
    const req = await as('sale2')(api().post('/api/v1/tour-requests'))
      .send({ partnerAgentId: ids.own, adultCount: 2 })
      .expect(201);
    await as('sale1')(api().get(`/api/v1/tour-requests/${req.body.id}`)).expect(404);
    const reqs = await as('sale1')(api().get('/api/v1/tour-requests')).query({ pageSize: 100 }).expect(200);
    expect(reqs.body.data.map((r: { id: number }) => r.id)).not.toContain(req.body.id);

    // Trưởng BP Thị trường thấy cả hai, lọc được "chưa phân công".
    await as('head')(api().get(`/api/v1/tour-requests/${req.body.id}`)).expect(200);
    const unassigned = await as('head')(api().get('/api/v1/partners'))
      .query({ owner: 'unassigned', pageSize: 100 })
      .expect(200);
    expect(unassigned.body.data.every((p: { owner: unknown }) => p.owner === null)).toBe(true);
  });

  it('the admin cannot deactivate a sale or drop the Sale role while they still own partners', async () => {
    // SALE-02 phụ trách ít nhất mã khách vừa tạo ở test trước.
    const res = await as('admin')(api().post(`/api/v1/users/${ids.sale2}/deactivate`)).expect(422);
    expect(JSON.stringify(res.body)).toMatch(/mã khách phụ trách/);
    await as('admin')(api().put(`/api/v1/users/${ids.sale2}/roles`))
      .send({ roleIds: [] })
      .expect(422);
    const me = await as('sale2')(api().get('/api/v1/auth/me')).expect(200);
    expect(me.body.id).toBe(ids.sale2); // tài khoản vẫn hoạt động, vai trò giữ nguyên
  });
});
