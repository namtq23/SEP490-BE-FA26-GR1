import type { Insertable, Updateable } from 'kysely';
import type { DB, Executor } from '../../db/database.js';
import { compact, hasKeys } from '../../shared/object.js';

export const catalogRepository = {
  // ---- Bộ phận ----
  listDepartments: (db: Executor) => db.selectFrom('department').selectAll().orderBy('code').execute(),
  insertDepartment: (db: Executor, v: Insertable<DB['department']>) =>
    db.insertInto('department').values(v).returningAll().executeTakeFirstOrThrow(),
  updateDepartment: (db: Executor, id: number, v: Updateable<DB['department']>) => {
    const values = compact(v);
    if (!hasKeys(values))
      return db.selectFrom('department').selectAll().where('id', '=', id).executeTakeFirst();
    return db.updateTable('department').set(values).where('id', '=', id).returningAll().executeTakeFirst();
  },

  // ---- Quyền & vai trò ----
  listPermissions: (db: Executor) => db.selectFrom('permission').selectAll().orderBy('code').execute(),
  findPermissionsByCodes: (db: Executor, codes: string[]) =>
    codes.length === 0
      ? Promise.resolve([])
      : db.selectFrom('permission').select(['id', 'code']).where('code', 'in', codes).execute(),
  listRoles: (db: Executor) => db.selectFrom('role').selectAll().orderBy('code').execute(),
  findRole: (db: Executor, id: number) =>
    db.selectFrom('role').selectAll().where('id', '=', id).executeTakeFirst(),
  listRolePermissionCodes: (db: Executor, roleIds: number[]) =>
    roleIds.length === 0
      ? Promise.resolve([])
      : db
          .selectFrom('rolePermission as rp')
          .innerJoin('permission as p', 'p.id', 'rp.permissionId')
          .select(['rp.roleId', 'p.code'])
          .where('rp.roleId', 'in', roleIds)
          .orderBy('p.code')
          .execute(),
  insertRole: (db: Executor, v: Insertable<DB['role']>) =>
    db.insertInto('role').values(v).returningAll().executeTakeFirstOrThrow(),
  updateRole: (db: Executor, id: number, v: Updateable<DB['role']>) => {
    const values = compact(v);
    if (!hasKeys(values)) return db.selectFrom('role').selectAll().where('id', '=', id).executeTakeFirst();
    return db.updateTable('role').set(values).where('id', '=', id).returningAll().executeTakeFirst();
  },
  async replaceRolePermissions(db: Executor, roleId: number, permissionIds: number[]) {
    let del = db.deleteFrom('rolePermission').where('roleId', '=', roleId);
    if (permissionIds.length > 0) del = del.where('permissionId', 'not in', permissionIds);
    await del.execute();
    if (permissionIds.length === 0) return;
    await db
      .insertInto('rolePermission')
      .values(permissionIds.map((permissionId) => ({ roleId, permissionId })))
      .onConflict((oc) => oc.doNothing())
      .execute();
  },

  // ---- Mùa ----
  listSeasons: (db: Executor) => db.selectFrom('season').selectAll().orderBy('startDate', 'desc').execute(),
  findSeason: (db: Executor, id: number) =>
    db.selectFrom('season').selectAll().where('id', '=', id).executeTakeFirst(),
  insertSeason: (db: Executor, v: Insertable<DB['season']>) =>
    db.insertInto('season').values(v).returningAll().executeTakeFirstOrThrow(),
  updateSeason: (db: Executor, id: number, v: Updateable<DB['season']>) => {
    const values = compact(v);
    if (!hasKeys(values)) return db.selectFrom('season').selectAll().where('id', '=', id).executeTakeFirst();
    return db.updateTable('season').set(values).where('id', '=', id).returningAll().executeTakeFirst();
  },

  // ---- Phân khúc thị trường ----
  listMarketSegments: (db: Executor) => db.selectFrom('marketSegment').selectAll().orderBy('code').execute(),
  insertMarketSegment: (db: Executor, v: Insertable<DB['marketSegment']>) =>
    db.insertInto('marketSegment').values(v).returningAll().executeTakeFirstOrThrow(),
  updateMarketSegment: (db: Executor, id: number, v: Updateable<DB['marketSegment']>) => {
    const values = compact(v);
    if (!hasKeys(values))
      return db.selectFrom('marketSegment').selectAll().where('id', '=', id).executeTakeFirst();
    return db.updateTable('marketSegment').set(values).where('id', '=', id).returningAll().executeTakeFirst();
  },
};

export type CatalogRepository = typeof catalogRepository;
