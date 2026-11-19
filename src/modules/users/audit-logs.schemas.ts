import { isoDate } from '../../docs/common.schemas.js';
import { z } from '../../docs/zod.js';
import { PaginationQuerySchema, paginatedSchema } from '../../shared/http/pagination.js';
import { AUDIT_AREAS } from './audit-logs.mapper.js';

export const AuditAreaSchema = z.enum(AUDIT_AREAS).openapi('AuditArea');

export const AuditLogQuerySchema = PaginationQuerySchema.extend({
  area: AuditAreaSchema.optional(),
  actorId: z.coerce.number().int().positive().optional(),
  from: isoDate().optional(),
  to: isoDate().optional(),
});
export type AuditLogQuery = z.output<typeof AuditLogQuerySchema>;

export const AuditEntrySchema = z
  .object({
    id: z.number().int(),
    at: z.string().openapi({ format: 'date-time' }),
    actorId: z.number().int().nullable(),
    actorName: z.string().nullable(),
    area: AuditAreaSchema,
    entity: z.string().openapi({ example: 'app_user' }),
    action: z.string().openapi({ example: 'sửa người dùng' }),
    target: z.string().openapi({ example: 'Nguyễn Lan (BBK-0016)' }),
    changes: z.array(
      z.object({ field: z.string(), before: z.string().optional(), after: z.string().optional() }),
    ),
  })
  .openapi('AuditEntry');
export const AuditPageSchema = paginatedSchema(AuditEntrySchema, 'AuditPage');
