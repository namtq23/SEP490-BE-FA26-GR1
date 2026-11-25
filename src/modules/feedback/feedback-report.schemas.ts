import { z } from '../../docs/zod.js';

const month = () =>
  z
    .string()
    .regex(/^\d{4}-(0[1-9]|1[0-2])$/, 'Tháng có dạng YYYY-MM')
    .openapi({ example: '2026-11' });

export const FeedbackReportQuerySchema = z
  .object({
    /** Tháng kết thúc tour, từ (gồm). */
    from: month().optional(),
    /** Tháng kết thúc tour, đến (gồm). */
    to: month().optional(),
    partnerAgentId: z.coerce.number().int().positive().optional(),
  })
  .refine((q) => !q.from || !q.to || q.from <= q.to, {
    message: 'Tháng bắt đầu phải trước tháng kết thúc',
    path: ['to'],
  });
export type FeedbackReportQuery = z.output<typeof FeedbackReportQuerySchema>;

/** Điểm của một nhóm: số phản hồi, điểm TB từng tiêu chí, điểm chung (TB mọi điểm 1–5), điểm giới thiệu TB. */
const ScoreFields = {
  responses: z.number().int(),
  averages: z.record(z.string(), z.number().nullable()),
  /** Trung bình mọi điểm 1–5 của nhóm; null khi chưa có điểm. */
  overall: z.number().nullable(),
  averageRecommend: z.number().nullable(),
};

export const FeedbackReportSchema = z
  .object({
    criteria: z.array(z.object({ code: z.string(), name: z.string() })),
    total: z.object({ ...ScoreFields, quotations: z.number().int() }),
    byTour: z.array(
      z.object({
        ...ScoreFields,
        quotationId: z.number().int(),
        quotationNumber: z.string(),
        tourName: z.string(),
        partnerName: z.string(),
        endDate: z.string(),
      }),
    ),
    byPartner: z.array(
      z.object({
        ...ScoreFields,
        partnerAgentId: z.number().int(),
        partnerName: z.string(),
        quotations: z.number().int(),
      }),
    ),
    byMonth: z.array(z.object({ ...ScoreFields, month: z.string(), quotations: z.number().int() })),
    /** Đoàn đã hoàn tất mà không có feedback, kèm lý do bỏ qua (UC-D07). */
    completedWithoutFeedback: z.array(
      z.object({
        groupId: z.number().int(),
        quotationId: z.number().int(),
        quotationNumber: z.string(),
        tourName: z.string(),
        partnerName: z.string(),
        endDate: z.string(),
        completedAt: z.string().nullable(),
        reason: z.string().nullable(),
      }),
    ),
  })
  .openapi('FeedbackReport');
export type FeedbackReportDto = z.output<typeof FeedbackReportSchema>;
