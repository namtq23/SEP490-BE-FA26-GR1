import { z } from 'zod';
import { OPINION_ASPECTS } from './opinion-aspects.js';

export const OpinionSchema = z.object({
  aspect: z.enum(OPINION_ASPECTS),
  polarity: z.enum(['POS', 'NEG', 'MIXED', 'NEUTRAL']),
  intensity: z.number().int().min(1).max(3),
  targetRef: z.string().nullable(),
  dayRef: z.string().nullable(),
  quote: z.string().max(200),
  quoteVi: z.string().max(300),
  controllable: z.boolean(),
  confidence: z.number().min(0).max(1),
});
export const FeedbackOpinionExtractionSchema = z.object({
  responses: z
    .array(
      z.object({
        feedbackId: z.number().int().positive(),
        countryCode: z
          .string()
          .regex(/^[A-Z]{2}$/)
          .nullable(),
        language: z.string().max(10),
        opinions: z.array(OpinionSchema).max(50),
      }),
    )
    .max(25),
});
export type ExtractedOpinion = z.infer<typeof OpinionSchema>;
export const ReviewOpinionSchema = z
  .object({
    reviewStatus: z.enum(['CONFIRMED', 'REJECTED']).optional(),
    aspect: z.enum(OPINION_ASPECTS).optional(),
    polarity: z.number().int().min(-1).max(1).optional(),
    target: z
      .object({
        type: z.enum(['TOUR', 'TOUR_DAY', 'HOTEL', 'RESTAURANT', 'ATTRACTION', 'VEHICLE_ROUTE']),
        id: z.number().int().positive(),
      })
      .optional(),
  })
  .refine((v) => Object.keys(v).length > 0, 'Cần ít nhất một thay đổi');
/** Duyệt nhiều ý một lần (vd các khách cùng nói một ý, hoặc "Xác nhận tất cả"). Không sửa thực thể/cực ở đây. */
export const BulkReviewOpinionSchema = z
  .object({
    ids: z.array(z.number().int().positive()).min(1).max(1000),
    reviewStatus: z.enum(['CONFIRMED', 'REJECTED']).optional(),
    aspect: z.enum(OPINION_ASPECTS).optional(),
  })
  .refine((v) => !!v.reviewStatus || !!v.aspect, 'Cần trạng thái duyệt hoặc khía cạnh mới');
export const ReextractSchema = z
  .object({
    quotationIds: z.array(z.number().int().positive()).max(1000).optional(),
    since: z.iso.date().optional(),
    all: z.boolean().optional(),
  })
  .refine((v) => !!v.all || !!v.since || !!v.quotationIds?.length, 'Chọn báo giá, mốc ngày hoặc toàn bộ');
