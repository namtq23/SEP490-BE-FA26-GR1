import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { withTransaction } from '../../src/db/transaction.js';
import { createE2EContext, login, uniqueSuffix, type E2EContext } from './setup.js';

describe('Partners: persisted directory and access control', () => {
  let ctx: E2EContext;
  let sale: string;
  let admin: string;
  let staff: string;
  let staffId: number;
  let id: number;
  const suffix = uniqueSuffix();
  const code = `PTN-${suffix}`;
  const api = () => request(ctx.app);
  const auth = (r: request.Test, token = sale) => r.set('authorization', `Bearer ${token}`);
  beforeAll(async () => {
    ctx = createE2EContext();
    sale = await login(ctx.app, 'SALE-01');
    admin = await login(ctx.app, 'QT-ADMIN');
    staffId = await withTransaction(ctx.database.db, 1, async (trx) => {
      const source = await trx
        .selectFrom('appUser')
        .select('passwordHash')
        .where('employeeCode', '=', 'SALE-01')
        .executeTakeFirstOrThrow();
      const role = await trx
        .selectFrom('role')
        .select('id')
        .where('code', '=', 'NHAN_VIEN_GIA')
        .executeTakeFirstOrThrow();
      const user = await trx
        .insertInto('appUser')
        .values({
          employeeCode: code,
          firstName: 'Partner',
          lastName: 'E2E',
          email: `${suffix}@partner.invalid`,
          passwordHash: source.passwordHash,
          status: 'ACTIVE',
        })
        .returning('id')
        .executeTakeFirstOrThrow();
      await trx.insertInto('userRole').values({ userId: user.id, roleId: role.id }).execute();
      return user.id;
    });
    staff = await login(ctx.app, code);
  });
  afterAll(async () => {
    if (ctx) {
      await withTransaction(ctx.database.db, 1, async (trx) => {
        if (id) {
          await trx.deleteFrom('tourRequest').where('partnerAgentId', '=', id).execute();
          await trx.deleteFrom('partnerAgent').where('id', '=', id).execute();
        }
        if (staffId) {
          await trx.deleteFrom('userRole').where('userId', '=', staffId).execute();
          // Login is audited; retain and lock the test identity to preserve audit foreign keys.
          await trx.updateTable('appUser').set({ status: 'LOCKED' }).where('id', '=', staffId).execute();
        }
      });
      await ctx.database.close();
    }
  });
  it('requires auth and restricts writes for price staff', async () => {
    await api().get('/api/v1/partners').expect(401);
    await auth(api().get('/api/v1/partners'), staff).expect(200);
    await auth(api().post('/api/v1/partners'), staff).send({ code, name: 'Forbidden' }).expect(403);
  });
  it('validates fields and creates a normalized persisted partner', async () => {
    await auth(api().post('/api/v1/partners')).send({ code, name: 'A', email: 'invalid' }).expect(400);
    await auth(api().post('/api/v1/partners')).send({ code, name: 'A', status: 'ACTIVE' }).expect(400);
    const r = await auth(api().post('/api/v1/partners'))
      .send({
        code: code.toLowerCase(),
        name: `  Partner ${suffix}  `,
        country: 'TW',
        phone: '123456',
        email: 'test@partner.invalid',
      })
      .expect(201);
    id = r.body.id;
    expect(r.body).toMatchObject({
      code,
      name: `Partner ${suffix}`,
      country: 'TW',
      contactName: null,
      quotationCount: 0,
    });
    expect((await auth(api().get(`/api/v1/partners/${id}`)).expect(200)).body.id).toBe(id);
  });
  it('rejects duplicate codes and searches the same paginated relation', async () => {
    await auth(api().post('/api/v1/partners'))
      .send({ code: code.toLowerCase(), name: 'Duplicate' })
      .expect(409);
    const r = await auth(api().get('/api/v1/partners'))
      .query({ search: suffix, country: 'TW', page: 1, pageSize: 1 })
      .expect(200);
    expect(r.body.meta).toMatchObject({ total: 1, totalPages: 1, page: 1 });
    expect(r.body.data[0].id).toBe(id);
  });
  it('updates only supplied fields and records the audit actor', async () => {
    await auth(api().patch(`/api/v1/partners/${id}`))
      .send({})
      .expect(400);
    await auth(api().patch(`/api/v1/partners/${id}`), staff)
      .send({ name: 'Forbidden' })
      .expect(403);
    const r = await auth(api().patch(`/api/v1/partners/${id}`))
      .send({ name: `Updated ${suffix}` })
      .expect(200);
    expect(r.body).toMatchObject({
      name: `Updated ${suffix}`,
      country: 'TW',
      phone: '123456',
      email: 'test@partner.invalid',
    });
    const actor = await ctx.database.db
      .selectFrom('appUser')
      .select('id')
      .where('employeeCode', '=', 'SALE-01')
      .executeTakeFirstOrThrow();
    const audit = await ctx.database.db
      .selectFrom('auditLog')
      .select('userId')
      .where('entityName', '=', 'partner_agent')
      .where('recordId', '=', id)
      .where('action', '=', 'UPDATE')
      .execute();
    expect(audit.some((a) => a.userId === actor.id)).toBe(true);
  });
  it('blocks even admin deletion when linked to a tour request', async () => {
    await withTransaction(ctx.database.db, 1, async (trx) => {
      await trx.insertInto('tourRequest').values({ requestCode: code, partnerAgentId: id }).execute();
    });
    await auth(api().delete(`/api/v1/partners/${id}`), admin).expect(422);
    expect((await auth(api().get(`/api/v1/partners/${id}`))).body.requestCount).toBe(1);
    await withTransaction(ctx.database.db, 1, async (trx) => {
      await trx.deleteFrom('tourRequest').where('requestCode', '=', code).execute();
    });
  });
  it('allows only admin to delete an unused partner', async () => {
    await auth(api().delete(`/api/v1/partners/${id}`)).expect(403);
    await auth(api().delete(`/api/v1/partners/${id}`), admin).expect(204);
    await auth(api().get(`/api/v1/partners/${id}`)).expect(404);
  });
});
