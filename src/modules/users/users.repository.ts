import { sql } from 'kysely';
import type { Executor } from '../../db/database.js';
import { offsetOf, type PageRequest } from '../../shared/http/pagination.js';
import { compact, hasKeys } from '../../shared/object.js';
import type { UserListQuery } from './users.schemas.js';
import { EMPLOYEE_CODE_PREFIX, nextEmployeeCodeFrom } from './employee-code.js';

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

  /** Vai trò (trong `roleIds`) có quyền `permissionCode`. */
  async rolesWithPermission(db: Executor, roleIds: number[], permissionCode: string): Promise<number[]> {
    if (roleIds.length === 0) return [];
    const rows = await db
      .selectFrom('rolePermission as rp')
      .innerJoin('permission as p', 'p.id', 'rp.permissionId')
      .select('rp.roleId')
      .where('rp.roleId', 'in', roleIds)
      .where('p.code', '=', permissionCode)
      .execute();
    return rows.map((r) => r.roleId);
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

  async insert(db: Executor, data: Required<Omit<UserWrite, 'status'>>): Promise<number> {
    const row = await db.insertInto('appUser').values(data).returning('id').executeTakeFirstOrThrow();
    return row.id;
  },

  /** Mã NV mới theo quy tắc BBK-0001 (xem `employee-code.ts`), dùng khi tạo user không truyền employeeCode. */
  async nextEmployeeCode(db: Executor): Promise<string> {
    const rows = await db
      .selectFrom('appUser')
      .select('employeeCode')
      .where('employeeCode', 'like', `${EMPLOYEE_CODE_PREFIX}%`)
      .execute();
    return nextEmployeeCodeFrom(rows.map((r) => r.employeeCode));
  },

  /** Trả false nếu không tồn tại. Patch rỗng chỉ kiểm tra tồn tại. */
  async update(db: Executor, id: number, patch: UserWrite): Promise<boolean> {
    const values = compact(patch);
    if (!hasKeys(values))
      return !!(await db.selectFrom('appUser').select('id').where('id', '=', id).executeTakeFirst());
    const res = await db.updateTable('appUser').set(values).where('id', '=', id).executeTakeFirst();
    return res.numUpdatedRows > 0n;
  },

  /** Xoá vĩnh viễn. Trả false nếu không tồn tại. */
  /** Người này đã từng thao tác (có dòng nhật ký mang user_id của họ) — nhật ký là bản chốt, không xoá được. */
  async hasActivity(db: Executor, id: number): Promise<boolean> {
    const row = await db
      .selectFrom('auditLog')
      .select('id')
      .where('userId', '=', id)
      .limit(1)
      .executeTakeFirst();
    return row !== undefined;
  },

  async delete(db: Executor, id: number): Promise<boolean> {
    const res = await db.deleteFrom('appUser').where('id', '=', id).executeTakeFirst();
    return res.numDeletedRows > 0n;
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
