import { z } from '../../docs/zod.js';
import { KNOWLEDGE_SOURCE_TYPES } from './knowledge.types.js';

export const ReindexBodySchema = z
  .strictObject({
    sourceTypes: z.array(z.enum(KNOWLEDGE_SOURCE_TYPES)).min(1),
  })
  .openapi('AiReindexInput');

export const ReindexResultSchema = z.object({ queued: z.number().int() }).openapi('AiReindexResult');

// BE-AIR-04 — POST /ai/tour-requests/parse
export const ParseBodySchema = z
  .strictObject({
    /** Văn bản đối tác gửi (email/WeChat/Zalo), 20–8000 ký tự — kiểm ở service để trả 422. */
    text: z.string().max(100_000),
    /** Saler đã biết đối tác thì gửi kèm: bỏ qua bước đoán đối tác. */
    partnerAgentId: z.number().int().positive().nullable().optional(),
  })
  .openapi('AiParseInput');

const nullableInt = z.number().int().nullable();
export const ParseResultSchema = z
  .object({
    extraction: z
      .record(z.string(), z.unknown())
      .openapi({ description: 'TourRequestExtraction (spec §6.1)' }),
    mapped: z.object({
      partnerCandidates: z.array(z.object({ id: z.number().int(), code: z.string(), name: z.string() })),
      areas: z.array(
        z.object({ mention: z.string(), administrativeAreaId: nullableInt, name: z.string().nullable() }),
      ),
      marketSegmentId: nullableInt,
      starTierId: nullableInt,
    }),
    draft: z.object({
      partnerAgentId: nullableInt,
      startDate: z.string().nullable(),
      endDate: z.string().nullable(),
      nights: nullableInt,
      adultCount: nullableInt,
      childCount: nullableInt,
      guideCount: nullableInt,
      areaIds: z.array(z.number().int()),
      starTierId: nullableInt,
      marketSegmentId: nullableInt,
      budgetPerPerson: z.number().nullable(),
      budgetCurrency: z.string().nullable(),
      requirements: z.string().nullable(),
    }),
    warnings: z.array(z.string()),
  })
  .openapi('AiParseResult');
