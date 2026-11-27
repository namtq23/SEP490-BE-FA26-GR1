import { z } from '../../docs/zod.js';

const LabelSchema = z.object({ vi: z.string(), en: z.string(), zh: z.string() });

export const FeedbackQuestionSchema = z
  .object({
    code: z.string(),
    kind: z.enum(['rating', 'field']),
    label: LabelSchema,
    /** Tiêu đề đúng chuẩn để dán vào Google Form / 问卷星. */
    title: z.string(),
  })
  .openapi('FeedbackQuestion');

export const FeedbackSourceSchema = z.enum(['GOOGLE_FORM', 'WENJUANXING']).openapi('FeedbackSource');
/** Nguồn của một phản hồi: CSV cũ (Google Form / 问卷星) hoặc khách tự gửi qua form của hệ thống. */
export const FeedbackResponseSourceSchema = z
  .enum(['GOOGLE_FORM', 'WENJUANXING', 'WEB_FORM'])
  .openapi('FeedbackResponseSource');

/** FE tự giải mã file (UTF-8 hoặc GBK của 问卷星) rồi gửi nội dung chữ; giới hạn dưới mức 1MB của body JSON. */
export const FeedbackPreviewBodySchema = z
  .object({
    source: FeedbackSourceSchema,
    csvText: z.string().min(1).max(900_000),
  })
  .openapi('FeedbackPreviewBody');
export type FeedbackPreviewBody = z.output<typeof FeedbackPreviewBodySchema>;

export const FeedbackImportBodySchema = FeedbackPreviewBodySchema.extend({
  /** Dòng thiếu mã tour mà Sale chọn gán vào báo giá này (số dòng theo bản xem trước). */
  assignRowNumbers: z.array(z.number().int().positive()).max(5000).default([]),
}).openapi('FeedbackImportBody');
export type FeedbackImportBody = z.output<typeof FeedbackImportBodySchema>;

const RatingsSchema = z.record(z.string(), z.number().int());

export const FeedbackPreviewRowSchema = z.object({
  rowNumber: z.number().int(),
  status: z.enum(['ok', 'duplicate', 'no_tour_code', 'other_tour', 'invalid']),
  errors: z.array(z.string()),
  tourCode: z.string().nullable(),
  submittedAtText: z.string().nullable(),
  respondentName: z.string().nullable(),
  nationality: z.string().nullable(),
  recommendScore: z.number().int().nullable(),
  ratings: RatingsSchema,
});

export const FeedbackPreviewSchema = z
  .object({
    rows: z.array(FeedbackPreviewRowSchema),
    missingCriteria: z.array(z.string()),
    counts: z.object({
      ok: z.number().int(),
      duplicate: z.number().int(),
      noTourCode: z.number().int(),
      otherTour: z.number().int(),
      invalid: z.number().int(),
    }),
  })
  .openapi('FeedbackPreview');
export type FeedbackPreviewDto = z.output<typeof FeedbackPreviewSchema>;

export const FeedbackImportResultSchema = z
  .object({ imported: z.number().int(), skipped: z.number().int() })
  .openapi('FeedbackImportResult');

export const FeedbackResponseSchema = z.object({
  id: z.number().int(),
  source: FeedbackResponseSourceSchema,
  submittedAtText: z.string().nullable(),
  respondentName: z.string().nullable(),
  nationality: z.string().nullable(),
  recommendScore: z.number().int().nullable(),
  bestComment: z.string().nullable(),
  improveComment: z.string().nullable(),
  contactConsent: z.boolean().nullable(),
  ratings: RatingsSchema,
  importedAt: z.string(),
});

export const FeedbackSummarySchema = z
  .object({
    count: z.number().int(),
    /** Điểm trung bình theo tiêu chí, làm tròn 2 chữ số; null khi chưa có ai chấm tiêu chí đó. */
    averages: z.record(z.string(), z.number().nullable()),
    averageRecommend: z.number().nullable(),
    responses: z.array(FeedbackResponseSchema),
  })
  .openapi('FeedbackSummary');
export type FeedbackSummaryDto = z.output<typeof FeedbackSummarySchema>;
