import { sql } from 'kysely';
import type { Executor } from '../../db/database.js';
import { offsetOf, type PageRequest } from '../../shared/http/pagination.js';
import { compact, hasKeys } from '../../shared/object.js';
import type { UserListQuery } from './users.schemas.js';

const USER_COLUMNS = [
  'id',
  'employeeCode',
  'firstName',
  'middleName',
  'lastName',
  'email',
  'status',
  'lastLoginAt',
  'createdAt',
] as const;

export interface UserWrite {
  employeeCode?: string;
  firstName?: string;
  middleName?: string | null;
  lastName?: string;
  email?: string;
  passwordHash?: string;
  status?: string;
}

export const usersRepository = {
  async list(db: Executor, q: UserListQuery & PageRequest) {
    let base = db.selectFrom('appUser');
    if (q.status) base = base.where('status', '=', q.status);
    if (q.search) {
      const term = `%${q.search}%`;
      base = base.where((eb) =>
        eb.or([
          eb('employeeCode', 'ilike', term),
          eb('email', 'ilike', term),
          eb(sql<string>`concat_ws(' ', last_name, middle_name, first_name)`, 'ilike', term),
        ]),
      );
    }
    // Lọc theo vai trò/bộ phận "chính" (mã nhỏ nhất, khớp với vai trò/bộ phận FE hiển thị đầu tiên).
    if (q.role) {
      const roleCode = q.role;
      base = base.where('id', 'in', (eb) =>
        eb
          .selectFrom('userRole as ur')
          .innerJoin('role as r', 'r.id', 'ur.roleId')
          .select('ur.userId')
          .groupBy('ur.userId')
          .having((hb) => hb.fn.min<string>('r.code'), '=', roleCode),
      );
    }
    if (q.department) {
      const departmentCode = q.department;
      base = base.where('id', 'in', (eb) =>
        eb
          .selectFrom('userDepartment as ud')
          .innerJoin('department as d', 'd.id', 'ud.departmentId')
          .select('ud.userId')
          .groupBy('ud.userId')
          .having((hb) => hb.fn.min<string>('d.code'), '=', departmentCode),
      );
    }
    const [rows, count] = await Promise.all([
      base.select(USER_COLUMNS).orderBy('id').limit(q.pageSize).offset(offsetOf(q)).execute(),
      base.select((eb) => eb.fn.countAll<number>().as('total')).executeTakeFirstOrThrow(),
    ]);
    return { rows, total: count.total };
  },

  findById(db: Executor, id: number) {
    return db.selectFrom('appUser').select(USER_COLUMNS).where('id', '=', id).executeTakeFirst();
  },

  listRoles(db: Executor, userIds: number[]) {
    if (userIds.length === 0) return Promise.resolve([]);
    return db
      .selectFrom('userRole as ur')
      .innerJoin('role as r', 'r.id', 'ur.roleId')
      .select(['ur.userId', 'r.id', 'r.code', 'r.name'])
      .where('ur.userId', 'in', userIds)
      .orderBy('r.code')
      .execute();
  },

  listDepartments(db: Executor, userIds: number[]) {
    if (userIds.length === 0) return Promise.resolve([]);
    return db
      .selectFrom('userDepartment as ud')
      .innerJoin('department as d', 'd.id', 'ud.departmentId')
      .select(['ud.userId', 'd.id', 'd.code', 'd.name'])
      .where('ud.userId', 'in', userIds)
      .orderBy('d.code')
      .execute();
  },

  /** Lấy id vai trò theo mã (role.code); mã không tồn tại bị bỏ qua. */
  findRoleIdsByCodes(db: Executor, codes: string[]) {
    if (codes.length === 0) return Promise.resolve([] as number[]);
    return db
      .selectFrom('role')
      .select('id')
      .where('code', 'in', codes)
      .execute()
      .then((rows) => rows.map((r) => r.id));
  },

  /** Lấy id bộ phận theo mã (department.code); mã không tồn tại bị bỏ qua. */
  findDepartmentIdsByCodes(db: Executor, codes: string[]) {
    if (codes.length === 0) return Promise.resolve([] as number[]);
    return db
      .selectFrom('department')
      .select('id')
      .where('code', 'in', codes)
      .execute()
      .then((rows) => rows.map((r) => r.id));
  },

  /** Mã NV mới: lớn nhất hiện có + 1 (chỉ đếm phần số của mã, vd NVG-012 → NV003). */
  async nextEmployeeCode(db: Executor): Promise<string> {
    const row = await db
      .selectFrom('appUser')
      .select(sql<number | null>`max((nullif(regexp_replace(employee_code, '[^0-9]', '', 'g'), ''))::int)`.as('max'))
      .executeTakeFirstOrThrow();
    const max = row.max ?? 0;
    return `NV${String(max + 1).padStart(3, '0')}`;
  },

  async insert(
    db: Executor,
    data: Required<Omit<UserWrite, 'status'>> & { status?: string },
  ): Promise<number> {
    const row = await db.insertInto('appUser').values(data).returning('id').executeTakeFirstOrThrow();
    return row.id;
  },

  /** Trả false nếu không tồn tại. Patch rỗng chỉ kiểm tra tồn tại. */
  async update(db: Executor, id: number, patch: UserWrite): Promise<boolean> {
    const values = compact(patch);
    if (!hasKeys(values))
      return !!(await db.selectFrom('appUser').select('id').where('id', '=', id).executeTakeFirst());
    const res = await db.updateTable('appUser').set(values).where('id', '=', id).executeTakeFirst();
    return res.numUpdatedRows > 0n;
  },

  /** Đồng bộ vai trò: xoá vai trò không còn trong danh sách, thêm vai trò mới. */
  async replaceRoles(db: Executor, userId: number, roleIds: number[]): Promise<void> {
    let del = db.deleteFrom('userRole').where('userId', '=', userId);
    if (roleIds.length > 0) del = del.where('roleId', 'not in', roleIds);
    await del.execute();
    if (roleIds.length === 0) return;
    await db
      .insertInto('userRole')
      .values(roleIds.map((roleId) => ({ userId, roleId })))
      .onConflict((oc) => oc.doNothing())
      .execute();
  },

  async replaceDepartments(db: Executor, userId: number, departmentIds: number[]): Promise<void> {
    let del = db.deleteFrom('userDepartment').where('userId', '=', userId);
    if (departmentIds.length > 0) del = del.where('departmentId', 'not in', departmentIds);
    await del.execute();
    if (departmentIds.length === 0) return;
    await db
      .insertInto('userDepartment')
      .values(departmentIds.map((departmentId) => ({ userId, departmentId })))
      .onConflict((oc) => oc.doNothing())
      .execute();
  },
};

export type UsersRepository = typeof usersRepository;
