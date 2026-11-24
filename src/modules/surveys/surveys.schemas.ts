import { z } from 'zod';

export const SurveyScoreInputSchema = z.object({
  criterionId: z.string().min(1),
  score: z.number().int().min(1).max(5).nullable(),
  note: z.string().optional(),
  criterionName: z.string().optional(),
  criterionDetail: z.string().optional(),
  isCustom: z.boolean().optional(),
});

export const SurveyCreateBodySchema = z.object({
  supplierId: z.coerce.number().int().positive(),
  surveyDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  generalNote: z.string().optional(),
  scores: z.array(SurveyScoreInputSchema),
});

export const SurveyUpdateBodySchema = SurveyCreateBodySchema.partial();

export const SurveyReviewBodySchema = z.object({
  comment: z.string().min(1),
});

export const SurveyListQuerySchema = z.object({
  supplierId: z.coerce.number().int().positive(),
});

export const SurveyPrepareQuerySchema = z.object({
  supplierId: z.coerce.number().int().positive(),
});
