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
  listSeasons: (db: Executor) => db.selectFrom('season').selectAll().orderBy('startDate', 'asc').execute(),
  findSeason: (db: Executor, id: number) =>
    db.selectFrom('season').selectAll().where('id', '=', id).executeTakeFirst(),
  findSeasonByCode: (db: Executor, code: string) =>
    db.selectFrom('season').select(['id']).where('code', '=', code).executeTakeFirst(),
  insertSeason: (db: Executor, v: Insertable<DB['season']>) =>
    db.insertInto('season').values(v).returningAll().executeTakeFirstOrThrow(),
  updateSeason: (db: Executor, id: number, v: Updateable<DB['season']>) => {
    const values = compact(v);
    if (!hasKeys(values)) return db.selectFrom('season').selectAll().where('id', '=', id).executeTakeFirst();
    return db.updateTable('season').set(values).where('id', '=', id).returningAll().executeTakeFirst();
  },
  setSeasonDisabled: (db: Executor, id: number, disabled: boolean) =>
    db.updateTable('season').set({ disabled }).where('id', '=', id).returningAll().executeTakeFirst(),
  deleteSeason: (db: Executor, id: number) => db.deleteFrom('season').where('id', '=', id).execute(),
  countServicePricesBySeason: (db: Executor, seasonIds: number[]) =>
    seasonIds.length === 0
      ? Promise.resolve([])
      : db
          .selectFrom('servicePrice')
          .select(['seasonId', (eb) => eb.fn.countAll<number>().as('total')])
          .where('seasonId', 'in', seasonIds)
          .groupBy('seasonId')
          .execute(),

  // ---- Phân khúc thị trường ----
  listMarketSegments: (db: Executor) =>
    db.selectFrom('marketSegment').selectAll().orderBy('sortOrder', 'asc').execute(),
  findMarketSegment: (db: Executor, id: number) =>
    db.selectFrom('marketSegment').selectAll().where('id', '=', id).executeTakeFirst(),
  findMarketSegmentByCode: (db: Executor, code: string) =>
    db.selectFrom('marketSegment').select(['id']).where('code', '=', code).executeTakeFirst(),
  maxMarketSegmentSortOrder: (db: Executor) =>
    db.selectFrom('marketSegment').select((eb) => eb.fn.max('sortOrder').as('maxSort')).executeTakeFirst(),
  insertMarketSegment: (db: Executor, v: Insertable<DB['marketSegment']>) =>
    db.insertInto('marketSegment').values(v).returningAll().executeTakeFirstOrThrow(),
  updateMarketSegment: (db: Executor, id: number, v: Updateable<DB['marketSegment']>) => {
    const values = compact(v);
    if (!hasKeys(values))
      return db.selectFrom('marketSegment').selectAll().where('id', '=', id).executeTakeFirst();
    return db.updateTable('marketSegment').set(values).where('id', '=', id).returningAll().executeTakeFirst();
  },
  setMarketSegmentDisabled: (db: Executor, id: number, disabled: boolean) =>
    db.updateTable('marketSegment').set({ disabled }).where('id', '=', id).returningAll().executeTakeFirst(),
  deleteMarketSegment: (db: Executor, id: number) =>
    db.deleteFrom('marketSegment').where('id', '=', id).execute(),
  countServicePricesBySegment: (db: Executor, segmentIds: number[]) =>
    segmentIds.length === 0
      ? Promise.resolve([])
      : db
          .selectFrom('servicePrice')
          .select(['marketSegmentId', (eb) => eb.fn.countAll<number>().as('total')])
          .where('marketSegmentId', 'in', segmentIds)
          .groupBy('marketSegmentId')
          .execute(),
  countQuotationsBySegment: (db: Executor, segmentIds: number[]) =>
    segmentIds.length === 0
      ? Promise.resolve([])
      : db
          .selectFrom('quotation')
          .select(['marketSegmentId', (eb) => eb.fn.countAll<number>().as('total')])
          .where('marketSegmentId', 'in', segmentIds)
          .where('deletedAt', 'is', null)
          .groupBy('marketSegmentId')
          .execute(),

  // ---- Hạng sao ----
  listStarTiers: (db: Executor) => db.selectFrom('starTier').selectAll().orderBy('sortOrder', 'asc').execute(),
  findStarTier: (db: Executor, id: number) =>
    db.selectFrom('starTier').selectAll().where('id', '=', id).executeTakeFirst(),
  findStarTierByCode: (db: Executor, code: string) =>
    db.selectFrom('starTier').select(['id']).where('code', '=', code).executeTakeFirst(),
  maxStarTierSortOrder: (db: Executor) =>
    db.selectFrom('starTier').select((eb) => eb.fn.max('sortOrder').as('maxSort')).executeTakeFirst(),
  insertStarTier: (db: Executor, v: Insertable<DB['starTier']>) =>
    db.insertInto('starTier').values(v).returningAll().executeTakeFirstOrThrow(),
  updateStarTier: (db: Executor, id: number, v: Updateable<DB['starTier']>) => {
    const values = compact(v);
    if (!hasKeys(values)) return db.selectFrom('starTier').selectAll().where('id', '=', id).executeTakeFirst();
    return db.updateTable('starTier').set(values).where('id', '=', id).returningAll().executeTakeFirst();
  },
  deleteStarTier: (db: Executor, id: number) => db.deleteFrom('starTier').where('id', '=', id).execute(),
  countHotelsByTier: (db: Executor) =>
    db
      .selectFrom('hotel')
      .select(['starRating', 'equivalentTier', (eb) => eb.fn.countAll<number>().as('total')])
      .where('starRating', 'is not', null)
      .where('equivalentTier', 'is not', null)
      .groupBy(['starRating', 'equivalentTier'])
      .execute(),

  // ---- Khu vực (quốc gia) ----
  listRegions: (db: Executor) => db.selectFrom('country').selectAll().orderBy('name').execute(),

  // ---- Vùng miền (vận chuyển) ----
  listVehicleRegions: (db: Executor) =>
    db.selectFrom('vehicleRegion').selectAll().orderBy('sortOrder').orderBy('name').execute(),
};

export type CatalogRepository = typeof catalogRepository;
