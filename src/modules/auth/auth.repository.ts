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

  /** Trả false nếu người dùng không tồn tại (0 dòng được cập nhật). */
  async updatePasswordHash(db: Executor, userId: number, passwordHash: string): Promise<boolean> {
    const res = await db
      .updateTable('appUser')
      .set({ passwordHash })
      .where('id', '=', userId)
      .executeTakeFirst();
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
      .orderBy('p.code')
      .execute();
    return rows.map((r) => r.code);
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
