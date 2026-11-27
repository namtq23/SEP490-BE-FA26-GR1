import { sql } from 'kysely';
import type { Executor } from '../../db/database.js';

export const authRepository = {
  findByLogin(db: Executor, login: string) {
    return db
      .selectFrom('appUser')
      .select(['id', 'employeeCode', 'email', 'passwordHash', 'status'])
      .where((eb) =>
        eb.or([
          eb('employeeCode', '=', login),
          eb(sql`lower(btrim(email))`, '=', login.trim().toLowerCase()),
        ]),
      )
      .executeTakeFirst();
  },

  findByEmail(db: Executor, email: string) {
    return db
      .selectFrom('appUser')
      .select(['id', 'email', 'firstName', 'middleName', 'lastName', 'passwordHash'])
      .where(sql`lower(btrim(email))`, '=', email)
      .executeTakeFirst();
  },

  /** Hash mật khẩu hiện tại; undefined nếu người dùng không tồn tại. */
  async findPasswordHash(db: Executor, userId: number): Promise<string | null | undefined> {
    const row = await db
      .selectFrom('appUser')
      .select('passwordHash')
      .where('id', '=', userId)
      .executeTakeFirst();
    return row?.passwordHash;
  },

  /**
   * Trả false nếu người dùng không tồn tại (0 dòng được cập nhật). Có `expectedHash` thì chỉ cập nhật khi
   * mật khẩu hiện tại vẫn là hash đó (chặn hai yêu cầu đặt lại song song cùng dùng một link).
   */
  async updatePasswordHash(
    db: Executor,
    userId: number,
    passwordHash: string,
    expectedHash?: string | null,
  ): Promise<boolean> {
    let q = db.updateTable('appUser').set({ passwordHash }).where('id', '=', userId);
    if (expectedHash !== undefined) {
      q =
        expectedHash === null
          ? q.where('passwordHash', 'is', null)
          : q.where('passwordHash', '=', expectedHash);
    }
    const res = await q.executeTakeFirst();
    return res.numUpdatedRows > 0n;
  },

  async touchLastLogin(db: Executor, userId: number): Promise<void> {
    await db
      .updateTable('appUser')
      .set({ lastLoginAt: sql`now()` })
      .where('id', '=', userId)
      .execute();
  },

  findActiveUser(db: Executor, userId: number) {
    return db
      .selectFrom('appUser')
      .select(['id', 'employeeCode'])
      .where('id', '=', userId)
      .where('status', '=', 'ACTIVE')
      .executeTakeFirst();
  },

  /** Quyền hiệu lực = quyền các vai trò ∪ quyền riêng GRANT − quyền riêng REVOKE (bảng user_permission). */
  async listPermissionCodes(db: Executor, userId: number): Promise<string[]> {
    const rows = await db
      .selectFrom('permission as p')
      .select('p.code')
      .where((eb) =>
        eb.and([
          eb.or([
            eb.exists(
              eb
                .selectFrom('userRole as ur')
                .innerJoin('rolePermission as rp', 'rp.roleId', 'ur.roleId')
                .select(sql.lit(1).as('one'))
                .where('ur.userId', '=', userId)
                .whereRef('rp.permissionId', '=', 'p.id'),
            ),
            eb.exists(
              eb
                .selectFrom('userPermission as up')
                .select(sql.lit(1).as('one'))
                .where('up.userId', '=', userId)
                .where('up.effect', '=', 'GRANT')
                .whereRef('up.permissionId', '=', 'p.id'),
            ),
          ]),
          eb.not(
            eb.exists(
              eb
                .selectFrom('userPermission as up')
                .select(sql.lit(1).as('one'))
                .where('up.userId', '=', userId)
                .where('up.effect', '=', 'REVOKE')
                .whereRef('up.permissionId', '=', 'p.id'),
            ),
          ),
        ]),
      )
      .execute();
    // Sắp bằng JS (mã byte) như effectivePermissions ở users: ORDER BY của Postgres phụ thuộc collation ('.' vs '_').
    return rows.map((r) => r.code).sort();
  },

  findProfile(db: Executor, userId: number) {
    return db
      .selectFrom('appUser')
      .select([
        'id',
        'employeeCode',
        'firstName',
        'middleName',
        'lastName',
        'email',
        'status',
        'lastLoginAt',
        'createdAt',
      ])
      .where('id', '=', userId)
      .executeTakeFirst();
  },

  listRoles(db: Executor, userId: number) {
    return db
      .selectFrom('userRole as ur')
      .innerJoin('role as r', 'r.id', 'ur.roleId')
      .select(['r.id', 'r.code', 'r.name'])
      .where('ur.userId', '=', userId)
      .orderBy('r.code')
      .execute();
  },

  listDepartments(db: Executor, userId: number) {
    return db
      .selectFrom('userDepartment as ud')
      .innerJoin('department as d', 'd.id', 'ud.departmentId')
      .select(['d.id', 'd.code', 'd.name'])
      .where('ud.userId', '=', userId)
      .orderBy('d.code')
      .execute();
  },
};

export type AuthRepository = typeof authRepository;
