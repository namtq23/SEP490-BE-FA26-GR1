import type { Executor } from '../../db/database.js';
import type { TxRunner } from '../../db/transaction.js';
import { BusinessRuleError, NotFoundError } from '../../shared/errors/index.js';
import { Permission } from '../../shared/permissions.js';
import type { UserPermissionsRepository } from './user-permissions.repository.js';
import type { PermissionEffect, SetUserPermissionsBody } from './user-permissions.schemas.js';
import type { UsersRepository } from './users.repository.js';

export interface UserPermissionsServiceDeps {
  db: Executor;
  runInTx: TxRunner;
  repo: UserPermissionsRepository;
  users: Pick<UsersRepository, 'findById' | 'listRoles'>;
}

const ADMIN_ROLE_CODE = 'QUAN_TRI';

type OverrideRow = Awaited<ReturnType<UserPermissionsRepository['listOverrides']>>[number];

const toOverride = ({ userId: _u, effect, ...o }: OverrideRow) => ({
  ...o,
  effect: effect as PermissionEffect,
});

/** Quyền hiệu lực = quyền vai trò ∪ GRANT − REVOKE (cùng công thức với auth.repository). */
export function effectivePermissions(
  rolePermissions: readonly string[],
  overrides: readonly { code: string; effect: PermissionEffect }[],
): string[] {
  const set = new Set(rolePermissions);
  for (const o of overrides) if (o.effect === 'GRANT') set.add(o.code);
  for (const o of overrides) if (o.effect === 'REVOKE') set.delete(o.code);
  return [...set].sort();
}

export function createUserPermissionsService(deps: UserPermissionsServiceDeps) {
  const { db, runInTx, repo, users } = deps;

  async function get(userId: number, executor: Executor = db) {
    if (!(await users.findById(executor, userId))) throw new NotFoundError('người dùng', userId);
    const [rolePermissions, rows] = await Promise.all([
      repo.listRolePermissionCodes(executor, userId),
      repo.listOverrides(executor, [userId]),
    ]);
    const overrides = rows.map(toOverride);
    return {
      userId,
      // Sắp như effectivePermissions (JS); thứ tự của Postgres phụ thuộc collation ('.' vs '_').
      rolePermissions: [...rolePermissions].sort(),
      overrides,
      effectivePermissions: effectivePermissions(rolePermissions, overrides),
    };
  }

  return {
    get,

    /** Danh sách user đang có quyền riêng (cho bảng "User đang có quyền riêng"). */
    async listUsersWithOverrides() {
      const list = await repo.listUsersWithOverrides(db);
      const ids = list.map((u) => u.id);
      const [roles, overrides] = await Promise.all([users.listRoles(db, ids), repo.listOverrides(db, ids)]);
      return list.map((u) => ({
        ...u,
        roles: roles.filter((r) => r.userId === u.id).map(({ userId: _u, ...r }) => r),
        overrides: overrides.filter((o) => o.userId === u.id).map(toOverride),
      }));
    },

    /**
     * Thay toàn bộ quyền riêng của user. Quyền GRANT mà vai trò đã có, hoặc REVOKE mà vai trò
     * không có, là thừa nên bị bỏ qua (không lưu).
     */
    async set(actorId: number, userId: number, input: SetUserPermissionsBody) {
      const codes = input.overrides.map((o) => o.code);
      const duplicated = codes.filter((c, i) => codes.indexOf(c) !== i);
      if (duplicated.length > 0)
        throw new BusinessRuleError(
          `Mỗi quyền chỉ được khai báo một lần: ${[...new Set(duplicated)].join(', ')}`,
        );
      if (codes.includes(Permission.UserAdmin))
        throw new BusinessRuleError('Quyền quản trị người dùng chỉ cấp hoặc bỏ qua vai trò Quản trị');

      return runInTx(actorId, async (trx) => {
        if (!(await users.findById(trx, userId))) throw new NotFoundError('người dùng', userId);
        const roles = await users.listRoles(trx, [userId]);
        // Giống đổi vai trò: không thêm/bớt quyền của quản trị viên khác.
        if (actorId !== userId && roles.some((r) => r.code === ADMIN_ROLE_CODE))
          throw new BusinessRuleError('Không đổi được quyền của quản trị viên khác');

        const found = await repo.findPermissionsByCodes(trx, [...new Set(codes)]);
        const missing = codes.filter((c) => !found.some((p) => p.code === c));
        if (missing.length > 0)
          throw new BusinessRuleError(`Mã quyền không tồn tại: ${missing.join(', ')}`, { missing });

        const rolePermissions = new Set(await repo.listRolePermissionCodes(trx, userId));
        const rows = input.overrides
          .filter((o) => (o.effect === 'GRANT') !== rolePermissions.has(o.code))
          .map((o) => ({ permissionId: found.find((p) => p.code === o.code)!.id, effect: o.effect }));
        await repo.replaceOverrides(trx, userId, rows, actorId);
        return get(userId, trx);
      });
    },
  };
}

export type UserPermissionsService = ReturnType<typeof createUserPermissionsService>;
