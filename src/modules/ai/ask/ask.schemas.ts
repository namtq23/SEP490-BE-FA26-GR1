import { isoDate } from '../../../docs/common.schemas.js';
import { z } from '../../../docs/zod.js';
import { ASK_INTENTS } from './ask-prompts.js';

const id = z.number().int().positive();

// BE-AQA-04 — POST /ai/ask (endpoints.md §1)
export const AskBodySchema = z
  .strictObject({
    /** 3–1000 ký tự — kiểm ở service để trả 422 kèm câu tiếng Việt. */
    question: z.string().max(5000),
    /** Gửi id để hỏi tiếp trong cùng hội thoại (chỉ người tạo). */
    conversationId: id.nullable().optional(),
    scope: z
      .strictObject({
        quotationId: id.nullable().optional(),
        quotationItemId: id.nullable().optional(),
        supplierId: id.nullable().optional(),
        date: isoDate().nullable().optional().openapi({ description: 'Ngày sử dụng dịch vụ' }),
        includeExpired: z.boolean().optional().openapi({ description: 'Tìm cả tài liệu đã hết hiệu lực' }),
      })
      .nullable()
      .optional(),
  })
  .openapi('AiAskInput');

const OpenSchema = z
  .union([
    z.object({
      kind: z.literal('DOCUMENT'),
      sourceType: z.string(),
      sourceId: z.number().int(),
      page: z.number().int().nullable(),
    }),
    z.object({ kind: z.literal('PRICE'), servicePriceId: z.number().int() }),
    z.object({ kind: z.literal('RULE'), ruleId: z.number().int() }),
    z.object({ kind: z.literal('RECORD'), sourceType: z.string(), sourceId: z.number().int() }),
  ])
  .openapi('AiCitationOpen');

export const AskCitationSchema = z
  .object({
    n: z.number().int(),
    sourceType: z.string().openapi({
      description: 'Loại nguồn nhúng (CONTRACT_DOC…) hoặc PRICE_REPOSITORY / PRICING_RULE (từ tool)',
    }),
    sourceId: z.number().int(),
    chunkId: z.number().int().nullable(),
    tool: z.string().nullable().openapi({ example: 'getServicePrices' }),
    title: z.string(),
    page: z.number().int().nullable(),
    quote: z.string(),
    validTo: z.string().nullable(),
    ocr: z.boolean(),
    open: OpenSchema,
  })
  .openapi('AiCitation');

export const AskResultSchema = z
  .object({
    conversationId: z.number().int(),
    messageId: z.number().int(),
    intent: z.enum(ASK_INTENTS),
    answer: z.string(),
    notFound: z.boolean(),
    confidence: z.number().nullable(),
    citations: z.array(AskCitationSchema),
    warnings: z.array(z.string()).openapi({ description: 'vd mayBeIncomplete khi hỏi chéo nhiều NCC' }),
    followUps: z.array(z.string()),
    suggestContact: z
      .object({ departmentCode: z.string(), departmentName: z.string() })
      .nullable()
      .openapi({ description: 'Khi notFound: bộ phận phụ trách NCC để hỏi nhân viên giá' }),
    searched: z.object({
      chunks: z.number().int(),
      sources: z.record(z.string(), z.number().int()),
    }),
  })
  .openapi('AiAskResult');
