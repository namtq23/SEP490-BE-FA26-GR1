import { sql } from 'kysely';
import type { Executor } from '../../db/database.js';
import { offsetOf, type PageRequest } from '../../shared/http/pagination.js';
import type { AuditRow } from './audit-logs.mapper.js';

export interface AuditLogFilter {
  entities?: { in?: string[]; notIn?: string[] };
  actorId?: number;
  from?: string;
  to?: string;
}

const toMap = (rows: { id: number; name: string }[]) => new Map(rows.map((r) => [r.id, r.name]));

/** Đọc nhật ký (chỉ đọc — bảng `audit_log` bị trigger chặn sửa/xoá). Mới nhất trước, chia trang. */
export const auditLogsRepository = {
  async listPage(
    db: Executor,
    f: AuditLogFilter,
    page: PageRequest,
  ): Promise<{ rows: AuditRow[]; total: number }> {
    let q = db.selectFrom('auditLog as a');
    if (f.entities?.in) q = q.where('a.entityName', 'in', f.entities.in.length ? f.entities.in : ['']);
    if (f.entities?.notIn?.length) q = q.where('a.entityName', 'not in', f.entities.notIn);
    if (f.actorId) q = q.where('a.userId', '=', f.actorId);
    if (f.from) q = q.where('a.createdAt', '>=', sql<Date>`${f.from}::date`);
    if (f.to) q = q.where('a.createdAt', '<', sql<Date>`${f.to}::date + 1`);
    const [rows, count] = await Promise.all([
      q
        .leftJoin('appUser as u', 'u.id', 'a.userId')
        .select([
          'a.id',
          'a.userId',
          'a.entityName',
          'a.recordId',
          'a.action',
          'a.oldData',
          'a.newData',
          'a.createdAt',
          sql<string | null>`nullif(btrim(concat_ws(' ', u.last_name, u.middle_name, u.first_name)), '')`.as(
            'actorName',
          ),
        ])
        .orderBy('a.id', 'desc')
        .limit(page.pageSize)
        .offset(offsetOf(page))
        .execute(),
      q.select((eb) => eb.fn.countAll<string>().as('n')).executeTakeFirstOrThrow(),
    ]);
    return { rows, total: Number(count.n) };
  },

  /** Tên vai trò / mã quyền / họ tên / bộ phận theo id, để nhật ký bảng nối đọc được. */
  async names(
    db: Executor,
    ids: { roles: number[]; permissions: number[]; users: number[]; departments: number[] },
  ) {
    const [roles, permissions, users, departments] = await Promise.all([
      ids.roles.length
        ? db.selectFrom('role').select(['id', 'name']).where('id', 'in', ids.roles).execute()
        : [],
      ids.permissions.length
        ? db
            .selectFrom('permission')
            .select(['id', 'code as name'])
            .where('id', 'in', ids.permissions)
            .execute()
        : [],
      ids.users.length
        ? db
            .selectFrom('appUser')
            .select(['id', sql<string>`btrim(concat_ws(' ', last_name, middle_name, first_name))`.as('name')])
            .where('id', 'in', ids.users)
            .execute()
        : [],
      ids.departments.length
        ? db.selectFrom('department').select(['id', 'name']).where('id', 'in', ids.departments).execute()
        : [],
    ]);
    return {
      roles: toMap(roles),
      permissions: toMap(permissions),
      users: toMap(users),
      departments: toMap(departments),
    };
  },
};
export type AuditLogsRepository = typeof auditLogsRepository;
