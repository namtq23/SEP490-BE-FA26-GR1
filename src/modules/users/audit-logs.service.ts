import type { Executor } from '../../db/database.js';
import { entitiesOf, toAuditEntry } from './audit-logs.mapper.js';
import type { AuditLogsRepository } from './audit-logs.repository.js';
import type { AuditLogQuery } from './audit-logs.schemas.js';

/** Nhật ký cho Quản trị: lọc theo khu vực / người / ngày, trả câu đã diễn giải. */
export function createAuditLogsService({ db, repo }: { db: Executor; repo: AuditLogsRepository }) {
  return {
    async list({ area, actorId, from, to, limit }: AuditLogQuery) {
      const rows = await repo.list(db, {
        entities: area ? entitiesOf(area) : undefined,
        actorId,
        from,
        to,
        limit,
      });
      return rows.map(toAuditEntry);
    },
  };
}
