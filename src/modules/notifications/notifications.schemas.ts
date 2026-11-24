import { PaginationQuerySchema, paginatedSchema } from '../../shared/http/pagination.js';
import { z } from '../../docs/zod.js';

/**
 * Thông báo cho saler (UC-Q07). `kind`: 5 sự kiện quét + 3 sự kiện duyệt báo giá (ghi ngay khi thao tác); FE map sang nhãn/route.
 */
export const NotificationKindSchema = z
  .enum([
    'quotation_expiring',
    'quotation_rule_drift',
    'quotation_supplier_price_expiring',
    'quotation_confirmed',
    'quotation_cancelled',
    'quotation_approval_requested',
    'quotation_approved',
    'quotation_rejected',
  ])
  .openapi('NotificationKind');
export type NotificationKind = z.output<typeof NotificationKindSchema>;

export const NotificationSchema = z
  .object({
    id: z.number().int(),
    kind: NotificationKindSchema,
    title: z.string(),
    link: z.string().nullable(),
    read: z.boolean(),
    at: z.string().openapi({ description: 'ISO 8601', example: '2026-11-23T08:00:00Z' }),
  })
  .openapi('Notification');
export type NotificationDto = z.output<typeof NotificationSchema>;

export const NotificationPageSchema = paginatedSchema(NotificationSchema, 'NotificationPage');

export const NotificationListQuerySchema = PaginationQuerySchema.extend({});
