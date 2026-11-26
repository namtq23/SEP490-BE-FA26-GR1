import type { Executor } from '../../db/database.js';
import type { PermissionEffect } from './user-permissions.schemas.js';

export interface OverrideWrite {
  permissionId: number;
  effect: PermissionEffect;
}

export const userPermissionsRepository = {
  /**
   * Mã quyền mặc định từ các vai trò của user (chưa tính quyền riêng). Sắp bằng JS `.sort()`
   * (mã byte) để khớp `[...set].sort()` ở effectivePermissions — không dùng `ORDER BY` ở DB vì
   * collation theo ngôn ngữ của hệ điều hành (vd đổi image DB Alpine → Debian) có thể xếp "." trước
   * "_" khác với so sánh theo mã ký tự; thêm COLLATE vào ORDER BY cũng lỗi với SELECT DISTINCT vì
   * biểu thức ORDER BY phải khớp nguyên văn cột trong danh sách DISTINCT (Postgres 42P10).
   */
  async listRolePermissionCodes(db: Executor, userId: number): Promise<string[]> {
    const rows = await db
      .selectFrom('userRole as ur')
      .innerJoin('rolePermission as rp', 'rp.roleId', 'ur.roleId')
      .innerJoin('permission as p', 'p.id', 'rp.permissionId')
      .select('p.code')
      .distinct()
      .where('ur.userId', '=', userId)
      .execute();
    return rows.map((r) => r.code).sort();
  },

  listOverrides(db: Executor, userIds: number[]) {
    if (userIds.length === 0) return Promise.resolve([]);
    return db
      .selectFrom('userPermission as up')
      .innerJoin('permission as p', 'p.id', 'up.permissionId')
      .select(['up.userId', 'p.code', 'p.name', 'p.module', 'up.effect', 'up.createdBy', 'up.createdAt'])
      .where('up.userId', 'in', userIds)
      .orderBy('p.code')
      .execute();
  },

  /** User có ít nhất một quyền riêng, sắp theo mã NV. */
  listUsersWithOverrides(db: Executor) {
    return db
      .selectFrom('appUser as u')
      .select(['u.id', 'u.employeeCode', 'u.firstName', 'u.middleName', 'u.lastName', 'u.email', 'u.status'])
      .where((eb) =>
        eb.exists(
          eb.selectFrom('userPermission as up').select('up.userId').whereRef('up.userId', '=', 'u.id'),
        ),
      )
      .orderBy('u.employeeCode')
      .execute();
  },

  findPermissionsByCodes(db: Executor, codes: string[]) {
    if (codes.length === 0) return Promise.resolve([]);
    return db.selectFrom('permission').select(['id', 'code']).where('code', 'in', codes).execute();
  },

  /**
   * Đồng bộ quyền riêng: xoá dòng không còn trong danh sách, thêm dòng mới,
   * đổi effect (GRANT ↔ REVOKE) thì cập nhật — dòng không đổi giữ nguyên để audit_log gọn.
   */
  async replaceOverrides(db: Executor, userId: number, rows: OverrideWrite[], actorId: number) {
    let del = db.deleteFrom('userPermission').where('userId', '=', userId);
    if (rows.length > 0)
      del = del.where(
        'permissionId',
        'not in',
        rows.map((r) => r.permissionId),
      );
    await del.execute();
    if (rows.length === 0) return;
    await db
      .insertInto('userPermission')
      .values(
        rows.map((r) => ({ userId, permissionId: r.permissionId, effect: r.effect, createdBy: actorId })),
      )
      .onConflict((oc) =>
        oc
          .columns(['userId', 'permissionId'])
          .doUpdateSet((eb) => ({
            effect: eb.ref('excluded.effect'),
            createdBy: eb.ref('excluded.createdBy'),
            createdAt: eb.ref('excluded.createdAt'),
          }))
          .whereRef('userPermission.effect', '<>', 'excluded.effect'),
      )
      .execute();
  },
};

export type UserPermissionsRepository = typeof userPermissionsRepository;
