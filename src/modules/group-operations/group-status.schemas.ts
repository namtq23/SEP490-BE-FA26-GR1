import { z } from '../../docs/zod.js';

/** Vòng đời đoàn (migration 0037). Đổi trạng thái chỉ qua set_travel_group_status(). */
export const GROUP_STATUSES = ['PREPARING', 'RUNNING', 'AWAITING_FEEDBACK', 'DONE', 'CANCELLED'] as const;
export const GroupStatusSchema = z.enum(GROUP_STATUSES).openapi('GroupStatus');
export type GroupStatus = z.output<typeof GroupStatusSchema>;

export const GroupStatusBody = z
  .object({
    to: GroupStatusSchema.exclude(['PREPARING']),
    reason: z
      .string()
      .trim()
      .max(2000)
      .optional()
      .openapi({ description: 'Bắt buộc khi huỷ, mở lại, hoặc hoàn tất đoàn chưa có feedback' }),
  })
  .openapi('GroupStatusBody');
export type GroupStatusInput = z.output<typeof GroupStatusBody>;
