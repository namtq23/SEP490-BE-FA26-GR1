import request from 'supertest';
import { beforeAll, afterAll, describe, it, expect } from 'vitest';
import { createE2EContext, login, uniqueSuffix, type E2EContext } from './setup.js';
describe('Internal visa rate approval', () => {
  let ctx: E2EContext;
  let worker: string;
  let manager: string;
  let outside: string;
  let seller: string;
  beforeAll(async () => {
    ctx = createE2EContext();
    worker = await login(ctx.app, 'NV-XV');
    manager = await login(ctx.app, 'QL-XV');
    outside = await login(ctx.app, 'NV-LT');
    seller = await login(ctx.app, 'SALE-01');
  });
  afterAll(async () => {
    await ctx?.database.close();
  });
  it('requires independent manager approval, protects pending/approved content and returns history', async () => {
    const api = (token: string) => ({
      get: (p: string) =>
        request(ctx.app)
          .get('/api/v1' + p)
          .set('Authorization', 'Bearer ' + token),
      post: (p: string, b: object) =>
        request(ctx.app)
          .post('/api/v1' + p)
          .set('Authorization', 'Bearer ' + token)
          .send(b),
      patch: (p: string, b: object) =>
        request(ctx.app)
          .patch('/api/v1' + p)
          .set('Authorization', 'Bearer ' + token)
          .send(b),
    });
    const nv = api(worker),
      ql = api(manager),
      other = api(outside),
      sale = api(seller);
    const input = {
      name: '[MẪU TEST] Visa ' + uniqueSuffix(),
      region: 'Demo',
      unitPrice: 30,
      currencyCode: 'USD',
      validFrom: '2026-01-01',
      validUntil: null,
    };
    let row = (await nv.post('/internal-visa-rates', input).expect(200)).body;
    const id = row.id;
    expect(row.status).toBe('DRAFT');
    expect(
      (await sale.get('/group-operations/visa-rates').expect(200)).body.some(
        (v: { id: number }) => v.id === id,
      ),
    ).toBe(false);
    await other.get('/internal-visa-rates').expect(403);
    await other.post('/internal-visa-rates', input).expect(403);
    await ql
      .patch('/internal-visa-rates/' + id, { revision: row.revision, input: { ...input, unitPrice: 31 } })
      .expect(403);
    row = (
      await nv
        .post(`/internal-visa-rates/${id}/review`, {
          action: 'SUBMIT',
          revision: row.revision,
          note: 'Đề nghị duyệt',
        })
        .expect(200)
    ).body;
    expect(row.status).toBe('PENDING');
    await nv.patch('/internal-visa-rates/' + id, { revision: row.revision, input }).expect(422);
    await nv
      .post(`/internal-visa-rates/${id}/review`, {
        action: 'APPROVE',
        revision: row.revision,
        note: 'Tự duyệt',
      })
      .expect(403);
    await ql
      .post(`/internal-visa-rates/${id}/review`, { action: 'RETURN', revision: row.revision, note: '  ' })
      .expect(400);
    row = (
      await ql
        .post(`/internal-visa-rates/${id}/review`, {
          action: 'RETURN',
          revision: row.revision,
          note: 'Cần kiểm tra lại mức giá',
        })
        .expect(200)
    ).body;
    expect(row).toMatchObject({ status: 'RETURNED', reviewNote: 'Cần kiểm tra lại mức giá' });
    row = (
      await nv
        .patch('/internal-visa-rates/' + id, { revision: row.revision, input: { ...input, unitPrice: 42 } })
        .expect(200)
    ).body;
    row = (
      await nv
        .post(`/internal-visa-rates/${id}/review`, {
          action: 'SUBMIT',
          revision: row.revision,
          note: 'Đã bổ sung',
        })
        .expect(200)
    ).body;
    const oldRevision = row.revision;
    row = (
      await ql
        .post(`/internal-visa-rates/${id}/review`, {
          action: 'APPROVE',
          revision: row.revision,
          note: 'Đồng ý giá sau kiểm tra',
        })
        .expect(200)
    ).body;
    expect(row).toMatchObject({ status: 'APPROVED', unitPrice: 42 });
    expect(row.approvedBy).toBeTruthy();
    await ql
      .post(`/internal-visa-rates/${id}/review`, {
        action: 'APPROVE',
        revision: oldRevision,
        note: 'Lặp thao tác',
      })
      .expect(409);
    await nv
      .patch('/internal-visa-rates/' + id, { revision: row.revision, input: { ...input, unitPrice: 1 } })
      .expect(422);
    expect(
      (await sale.get('/group-operations/visa-rates').expect(200)).body.some(
        (v: { id: number; unitPrice: number }) => v.id === id && v.unitPrice === 42,
      ),
    ).toBe(true);
    const history = (await ql.get('/internal-visa-rates/' + id).expect(200)).body;
    expect(history.events.map((e: { event: string }) => e.event)).toEqual([
      'APPROVED',
      'SUBMITTED',
      'UPDATED',
      'RETURNED',
      'SUBMITTED',
      'CREATED',
    ]);
    let own = (
      await ql.post('/internal-visa-rates', { ...input, name: input.name + ' quản lý nhập' }).expect(200)
    ).body;
    own = (
      await ql
        .post(`/internal-visa-rates/${own.id}/review`, {
          action: 'SUBMIT',
          revision: own.revision,
          note: 'Gửi người khác kiểm tra',
        })
        .expect(200)
    ).body;
    await ql
      .post(`/internal-visa-rates/${own.id}/review`, {
        action: 'APPROVE',
        revision: own.revision,
        note: 'Không được tự duyệt',
      })
      .expect(403);
  });
});
