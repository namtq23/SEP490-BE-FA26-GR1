import type { Executor } from '../../db/database.js';
import { toPage } from '../../shared/http/pagination.js';
import { entitiesOf, referencedIds, toAuditEntry } from './audit-logs.mapper.js';
import type { AuditLogsRepository } from './audit-logs.repository.js';
import type { AuditLogQuery } from './audit-logs.schemas.js';

/** Nhật ký cho Quản trị: lọc theo khu vực / người / ngày, chia trang, trả câu đã diễn giải. */
export function createAuditLogsService({ db, repo }: { db: Executor; repo: AuditLogsRepository }) {
  return {
    async list({ area, actorId, from, to, page, pageSize }: AuditLogQuery) {
      const { rows, total } = await repo.listPage(
        db,
        { entities: area ? entitiesOf(area) : undefined, actorId, from, to },
        { page, pageSize },
      );
      const names = await repo.names(db, referencedIds(rows));
      return toPage(
        rows.map((row) => toAuditEntry(row, names)),
        total,
        { page, pageSize },
      );
    },
  };
}
