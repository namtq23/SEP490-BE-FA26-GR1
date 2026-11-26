import { z } from '../../../docs/zod.js';
import { ASK_INTENTS } from '../ask/ask-prompts.js';
import { AskCitationSchema } from '../ask/ask.schemas.js';
import { OPENABLE_SOURCE_TYPES } from './source-open.service.js';

// BE-AQA-06 — GET /ai/conversations/:id
export const ConversationSchema = z
  .object({
    id: z.number().int(),
    scope: z.record(z.string(), z.unknown()),
    createdAt: z.string().openapi({ format: 'date-time' }),
    messages: z.array(
      z.object({
        id: z.number().int(),
        question: z.string(),
        intent: z.enum(ASK_INTENTS),
        answer: z.string(),
        notFound: z.boolean(),
        citations: z.array(AskCitationSchema),
        confidence: z.number().nullable(),
        rating: z.union([z.literal(1), z.literal(-1)]).nullable(),
        ratingComment: z.string().nullable(),
        createdAt: z.string().openapi({ format: 'date-time' }),
      }),
    ),
  })
  .openapi('AiConversation');

// BE-AQA-06 — POST /ai/messages/:id/rating
export const RatingBodySchema = z
  .strictObject({
    rating: z.union([z.literal(1), z.literal(-1)]).openapi({ description: '1 = 👍, -1 = 👎' }),
    comment: z
      .string()
      .max(500)
      .nullable()
      .optional()
      .openapi({ example: 'Sai trang, điều khoản nằm ở phụ lục 2' }),
  })
  .openapi('AiRatingInput');

// BE-AQA-06 — GET /ai/sources/:sourceType/:sourceId/open
export const SourceOpenParamsSchema = z.object({
  sourceType: z.enum(OPENABLE_SOURCE_TYPES),
  sourceId: z.coerce.number().int().positive(),
});

export const SourceOpenQuerySchema = z.object({
  page: z.coerce.number().int().positive().optional().openapi({ description: 'Trang PDF của trích dẫn' }),
});

export const OpenedSourceSchema = z
  .object({
    url: z
      .string()
      .nullable()
      .openapi({ description: 'File gốc (HĐ / phụ lục / bảng giá); null với nguồn trong app' }),
    path: z.string().openapi({ example: '/suppliers/3', description: 'Màn hình tương ứng trong app' }),
    page: z.number().int().nullable(),
    mime: z.string().nullable().openapi({ example: 'application/pdf' }),
  })
  .openapi('AiOpenedSource');
