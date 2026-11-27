import { z } from '../../docs/zod.js';
import { FeedbackQuestionSchema } from './feedback.schemas.js';

export const FeedbackTokenParamSchema = z.object({
  token: z.string().regex(/^[0-9a-f]{32}$/, 'Link form không hợp lệ'),
});

const text = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .nullable()
    .optional()
    .transform((v) => v || null);

/** Nội dung form công khai: thông tin chuyến để khách nhận ra tour + bộ câu hỏi đang dùng. */
export const PublicFeedbackFormSchema = z
  .object({
    tourName: z.string(),
    startDate: z.string(),
    endDate: z.string(),
    /** false = đoàn chưa chạy / đã hoàn tất / huỷ → không nhận phản hồi. */
    open: z.boolean(),
    questions: z.array(FeedbackQuestionSchema),
  })
  .openapi('PublicFeedbackForm');

export const PublicFeedbackBodySchema = z
  .strictObject({
    language: z.enum(['vi', 'en', 'zh']),
    name: text(200),
    nationality: text(100),
    /** Mã tiêu chí → điểm 1–5; chỉ nhận tiêu chí đang bật. */
    ratings: z.record(z.string().max(30), z.number().int().min(1).max(5)),
    recommend: z.number().int().min(0).max(10).nullable().optional(),
    best: text(2000),
    improve: text(2000),
    consent: z.boolean().nullable().optional(),
    /** Ô ẩn chống bot: người thật để trống. */
    website: z.string().max(200).optional(),
  })
  .openapi('PublicFeedbackBody');
export type PublicFeedbackBody = z.output<typeof PublicFeedbackBodySchema>;

/** Link form của đoàn cho Sale/HDV (FE ghép thành `<origin>/f/<token>` và làm QR). */
export const GroupFeedbackFormSchema = z
  .object({ token: z.string(), open: z.boolean(), groupStatus: z.string() })
  .openapi('GroupFeedbackForm');
