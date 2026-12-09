import { z } from '../../../docs/zod.js';
export const DraftParamsSchema = z.object({
  id: z.coerce.number().int().positive(),
  draftId: z.coerce.number().int().positive(),
});
export const DraftCreateSchema = z.strictObject({
  mode: z.enum(['FROM_TEMPLATE', 'FROM_CUSTOMER', 'COMPOSE']),
  baseTourId: z.number().int().positive().optional(),
  applyFixes: z.boolean().optional(),
});
export const DraftApplySchema = z
  .strictObject({
    opIds: z.array(z.string().min(1)).max(500).optional(),
    applyPlan: z.literal(true).optional(),
    name: z.string().trim().min(1).max(255).optional(),
    confirmStale: z.boolean().optional(),
  })
  .refine((v) => Boolean(v.applyPlan) !== Boolean(v.opIds), 'Chọn áp dụng kế hoạch hoặc danh sách thao tác.');
const ModelItemSchema = z.strictObject({
  ref: z.string().max(30),
  kind: z.enum(['ACCOMMODATION', 'DINING', 'ATTRACTION', 'TRANSPORT']),
  meals: z.array(z.enum(['B', 'L', 'D'])).max(3),
  note: z.string().max(300),
  source: z.enum(['REQUEST', 'CUSTOMER', 'TEMPLATE', 'DIETARY', 'MARKET_RISK', 'MARKET_STRENGTH', 'PRICE']),
});
export const ItineraryModelSchema = z.strictObject({
  title: z.string().min(1).max(255),
  days: z
    .array(
      z.strictObject({
        dayNumber: z.number().int().min(1).max(60),
        title: z.string().max(200),
        areaRef: z.string().max(30),
        overnightAreaRef: z.string().max(30).nullable(),
        items: z.array(ModelItemSchema).max(100),
        description: z.string().max(600),
        why: z
          .array(
            z.strictObject({
              text: z.string().max(500),
              feedbackIds: z.array(z.number().int().positive()).max(10),
            }),
          )
          .max(20),
      }),
    )
    .min(1)
    .max(60),
  assumptions: z.array(z.string().max(500)).max(20),
  openQuestions: z.array(z.string().max(500)).max(30),
});
export type ModelPlan = z.infer<typeof ItineraryModelSchema>;
export type DraftCreate = z.infer<typeof DraftCreateSchema>;
export type DraftApply = z.infer<typeof DraftApplySchema>;
/** Detailed response is an evolving server-owned plan; explicit documentation for top-level keys. */
export const DraftResponseSchema = z.object({
  id: z.number().int(),
  mode: z.string(),
  stale: z.boolean(),
  baseTourId: z.number().nullable(),
  score: z.number(),
  scoreParts: z.record(z.string(), z.number()),
  estimate: z.object({
    pricePerPerson: z.number().nullable(),
    currency: z.string().nullable(),
    missingPriceCount: z.number(),
    error: z.string().nullable(),
    withinBudget: z.boolean().nullable(),
    budgetGap: z.number().nullable(),
  }),
  plan: z.object({
    title: z.string(),
    days: z.array(z.record(z.string(), z.unknown())),
    assumptions: z.array(z.string()),
    openQuestions: z.array(z.string()),
  }),
  ops: z.array(z.record(z.string(), z.unknown())),
  violations: z.array(z.record(z.string(), z.unknown())),
  warnings: z.array(z.record(z.string(), z.unknown())),
  createdAt: z.string(),
  appliedTourId: z.number().nullable(),
  appliedAt: z.string().nullable(),
});
