import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { withTransaction } from '../../src/db/transaction.js';
import { createE2EContext, login, uniqueSuffix, type E2EContext } from './setup.js';

describe('User permission overrides: GRANT/REVOKE on top of role permissions', () => {
  let ctx: E2EContext;
  let admin: string;
  let sale: string;
  let staffId: number;
  let adminId: number;
  const suffix = uniqueSuffix();
  const code = `UP-${suffix}`;
  const api = () => request(ctx.app);
  const auth = (r: request.Test, token = admin) => r.set('authorization', `Bearer ${token}`);
  const loginStaff = () => login(ctx.app, code);

  beforeAll(async () => {
    ctx = createE2EContext();
    admin = await login(ctx.app, 'QT-ADMIN');
    sale = await login(ctx.app, 'SALE-01');
    ({ staffId, adminId } = await withTransaction(ctx.database.db, 1, async (trx) => {
      const source = await trx
        .selectFrom('appUser')
        .select(['id', 'passwordHash'])
        .where('employeeCode', '=', 'SALE-01')
        .executeTakeFirstOrThrow();
      const adminRow = await trx
        .selectFrom('appUser')
        .select('id')
        .where('employeeCode', '=', 'QT-ADMIN')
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
          firstName: 'Perm',
          lastName: 'E2E',
          email: `${suffix}@perm.invalid`,
          passwordHash: source.passwordHash,
          status: 'ACTIVE',
        })
        .returning('id')
        .executeTakeFirstOrThrow();
      await trx.insertInto('userRole').values({ userId: user.id, roleId: role.id }).execute();
      return { staffId: user.id, adminId: adminRow.id };
    }));
  });

  afterAll(async () => {
    if (ctx) {
      if (staffId)
        await withTransaction(ctx.database.db, 1, async (trx) => {
          await trx.deleteFrom('userPermission').where('userId', '=', staffId).execute();
          await trx.deleteFrom('userRole').where('userId', '=', staffId).execute();
          // Đăng nhập có audit: giữ user (khoá lại) để không vỡ khoá ngoại audit_log.
          await trx.updateTable('appUser').set({ status: 'LOCKED' }).where('id', '=', staffId).execute();
        });
      await ctx.database.close();
    }
  });

  it('is admin-only', async () => {
    await api().get(`/api/v1/users/${staffId}/permissions`).expect(401);
    await auth(api().get(`/api/v1/users/${staffId}/permissions`), sale).expect(403);
    await auth(api().put(`/api/v1/users/${staffId}/permissions`), sale)
      .send({ overrides: [] })
      .expect(403);
    await auth(api().get('/api/v1/users/permission-overrides'), sale).expect(403);
  });

  it('starts with role permissions only', async () => {
    const res = await auth(api().get(`/api/v1/users/${staffId}/permissions`)).expect(200);
    expect(res.body.overrides).toEqual([]);
    expect(res.body.rolePermissions).toContain('supplier.view');
    expect(res.body.effectivePermissions).toEqual(res.body.rolePermissions);
    const staff = await loginStaff();
    await auth(api().get('/api/v1/quotations'), staff).expect(403);
    await auth(api().get('/api/v1/suppliers'), staff).expect(200);
  });

  it('applies GRANT and REVOKE to /auth/me and permission checks immediately', async () => {
    const staff = await loginStaff();
    const res = await auth(api().put(`/api/v1/users/${staffId}/permissions`))
      .send({
        overrides: [
          { code: 'quotation.view', effect: 'GRANT' },
          { code: 'supplier.view', effect: 'REVOKE' },
          { code: 'supplier.manage', effect: 'REVOKE' },
          { code: 'price.view', effect: 'GRANT' }, // vai trò đã có → bỏ qua
        ],
      })
      .expect(200);
    expect(res.body.overrides.map((o: { code: string; effect: string }) => `${o.effect}:${o.code}`)).toEqual([
      'GRANT:quotation.view',
      'REVOKE:supplier.manage',
      'REVOKE:supplier.view',
    ]);
    expect(res.body.overrides[0]).toMatchObject({ createdBy: adminId, name: expect.any(String) });
    expect(res.body.effectivePermissions).toContain('quotation.view');
    expect(res.body.effectivePermissions).not.toContain('supplier.view');

    // Token cũ vẫn dùng được: quyền được nạp lại mỗi request.
    const me = await auth(api().get('/api/v1/auth/me'), staff).expect(200);
    expect(me.body.permissions).toEqual(res.body.effectivePermissions);
    await auth(api().get('/api/v1/quotations'), staff).expect(200);
    await auth(api().get('/api/v1/suppliers'), staff).expect(403);
  });

  it('lists the user among users with overrides', async () => {
    const res = await auth(api().get('/api/v1/users/permission-overrides')).expect(200);
    const row = res.body.find((u: { id: number }) => u.id === staffId);
    expect(row).toMatchObject({
      employeeCode: code,
      roles: [expect.objectContaining({ code: 'NHAN_VIEN_GIA' })],
    });
    expect(row.overrides).toHaveLength(3);
  });

  it('writes audit_log rows attributed to the admin', async () => {
    const rows = await ctx.database.db
      .selectFrom('auditLog')
      .select(['userId', 'action'])
      .where('entityName', '=', 'user_permission')
      .where('recordId', '=', staffId)
      .execute();
    expect(rows.length).toBeGreaterThanOrEqual(3);
    expect(rows.every((r) => r.userId === adminId)).toBe(true);
  });

  it('flips an effect and removes overrides that are no longer listed', async () => {
    const res = await auth(api().put(`/api/v1/users/${staffId}/permissions`))
      .send({ overrides: [{ code: 'supplier.view', effect: 'REVOKE' }] })
      .expect(200);
    expect(res.body.overrides.map((o: { code: string }) => o.code)).toEqual(['supplier.view']);
    expect(res.body.effectivePermissions).toContain('supplier.manage');
    expect(res.body.effectivePermissions).not.toContain('quotation.view');
  });

  it('rejects invalid input and protected cases', async () => {
    const put = (id: number, overrides: unknown) =>
      auth(api().put(`/api/v1/users/${id}/permissions`)).send({ overrides });
    await put(staffId, [{ code: 'quotation.view', effect: 'MAYBE' }]).expect(400);
    await put(staffId, [{ code: 'nope.view', effect: 'GRANT' }]).expect(422);
    await put(staffId, [{ code: 'user.admin', effect: 'GRANT' }]).expect(422);
    await put(staffId, [
      { code: 'rule.manage', effect: 'GRANT' },
      { code: 'rule.manage', effect: 'REVOKE' },
    ]).expect(422);
    await put(999_999_999, []).expect(404);
  });

  it('clears all overrides with an empty list', async () => {
    const res = await auth(api().put(`/api/v1/users/${staffId}/permissions`))
      .send({ overrides: [] })
      .expect(200);
    expect(res.body.overrides).toEqual([]);
    expect(res.body.effectivePermissions).toEqual(res.body.rolePermissions);
    const list = await auth(api().get('/api/v1/users/permission-overrides')).expect(200);
    expect(list.body.some((u: { id: number }) => u.id === staffId)).toBe(false);
  });
});
