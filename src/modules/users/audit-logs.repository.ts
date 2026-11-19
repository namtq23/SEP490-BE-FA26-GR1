import { sql } from 'kysely';
import type { Executor } from '../../db/database.js';
import type { AuditRow } from './audit-logs.mapper.js';

export interface AuditLogFilter {
  entities?: { in?: string[]; notIn?: string[] };
  actorId?: number;
  from?: string;
  to?: string;
  limit: number;
}

/** Đọc nhật ký (chỉ đọc — bảng `audit_log` bị trigger chặn sửa/xoá). Mới nhất trước. */
export const auditLogsRepository = {
  async list(db: Executor, f: AuditLogFilter): Promise<AuditRow[]> {
    let q = db
      .selectFrom('auditLog as a')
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
      ]);
    if (f.entities?.in) q = q.where('a.entityName', 'in', f.entities.in.length ? f.entities.in : ['']);
    if (f.entities?.notIn?.length) q = q.where('a.entityName', 'not in', f.entities.notIn);
    if (f.actorId) q = q.where('a.userId', '=', f.actorId);
    if (f.from) q = q.where('a.createdAt', '>=', sql<Date>`${f.from}::date`);
    if (f.to) q = q.where('a.createdAt', '<', sql<Date>`${f.to}::date + 1`);
    return q.orderBy('a.id', 'desc').limit(f.limit).execute();
  },
};
export type AuditLogsRepository = typeof auditLogsRepository;
