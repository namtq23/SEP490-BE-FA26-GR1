import { z } from '../../docs/zod.js';
import { KNOWLEDGE_SOURCE_TYPES } from './knowledge.types.js';
import { MAX_DOCUMENT_BYTES } from './documents/document-file.js';

/** Độ dài base64 của file lớn nhất cho phép, cộng chỗ cho tiền tố data URL. */
export const MAX_DOCUMENT_BASE64_CHARS = Math.ceil(MAX_DOCUMENT_BYTES / 3) * 4 + 256;

export const ReindexBodySchema = z
  .strictObject({
    sourceTypes: z.array(z.enum(KNOWLEDGE_SOURCE_TYPES)).min(1),
  })
  .openapi('AiReindexInput');

export const ReindexResultSchema = z.object({ queued: z.number().int() }).openapi('AiReindexResult');

// BE-AIR-04 — POST /ai/tour-requests/parse
export const ParseBodySchema = z
  .strictObject({
    /** Văn bản đối tác gửi (email/WeChat/Zalo), 20–12000 ký tự — kiểm ở service để trả 422. */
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
      /** Lịch trình từng ngày khách gửi (rỗng nếu văn bản không có). */
      itinerary: z.array(
        z.object({
          dayNumber: z.number().int(),
          title: z.string(),
          places: z.array(z.string()),
          province: z.string().nullable(),
          hotel: z.string().nullable(),
          hotelStars: nullableInt,
          meals: z.array(z.enum(['B', 'L', 'D'])),
        }),
      ),
    }),
    warnings: z.array(z.string()),
  })
  .openapi('AiParseResult');

// BE-AIR-10 — POST /ai/documents/to-markdown (PDF/Word đối tác → Markdown, saler xem/sửa rồi /parse)
export const DocumentMarkdownBodySchema = z
  .strictObject({
    fileName: z.string().trim().min(1).max(255),
    /**
     * Nội dung file base64 (PDF, .doc, .docx; có thể kèm tiền tố data URL). Giới hạn chuỗi đủ cho file 30 MB
     * (base64 dài hơn 4/3); dung lượng thật kiểm ở service để trả 422 với câu rõ ràng.
     */
    contentBase64: z.string().min(1).max(MAX_DOCUMENT_BASE64_CHARS),
  })
  .openapi('AiDocumentMarkdownInput');

const pageNumbers = z.array(z.number().int());
export const DocumentMarkdownResultSchema = z
  .object({
    fileName: z.string(),
    /** Loại file nhận theo nội dung. */
    kind: z.enum(['PDF', 'DOC', 'DOCX']),
    /** Mỗi trang một mục "## Trang n"; trang ảnh ghi "(đọc từ ảnh)". */
    markdown: z.string(),
    pages: z.number().int(),
    textPages: pageNumbers,
    ocrPages: pageNumbers,
    emptyPages: pageNumbers,
    skippedPages: pageNumbers,
    warnings: z.array(z.string()),
    /** Lấy lại kết quả đã đọc trước đó (cùng file), không gọi AI. */
    cached: z.boolean(),
  })
  .openapi('AiDocumentMarkdownResult');

// BE-AIR-07 — gợi ý chuyến giống
export const SuggestionsBodySchema = z
  .strictObject({
    /** true = tính lại kể cả khi còn kết quả lưu. */
    refresh: z.boolean().default(false),
    limit: z.number().int().min(1).max(5).default(3),
  })
  .openapi('AiSuggestionsInput');

export const SuggestionAcceptParamsSchema = z.object({
  id: z.coerce.number().int().positive(),
  tourId: z.coerce.number().int().positive(),
});

const parts = z.object({
  area: z.number(),
  days: z.number(),
  stars: z.number(),
  market: z.number(),
  semantic: z.number(),
  feedback: z.number().optional(),
});
export const SuggestionsResultSchema = z
  .object({
    requestId: z.number().int(),
    computedAt: z.string(),
    candidates: z.array(
      z.object({
        tourId: z.number().int(),
        name: z.string(),
        kind: z.enum(['TEMPLATE', 'CONFIRMED_PROGRAM']),
        rank: z.number().int(),
        score: z.number(),
        scoreParts: parts,
        estimate: z
          .object({
            pricePerPerson: z.number(),
            currency: z.string(),
            paying: nullableInt,
            foc: nullableInt,
            missingPriceCount: z.number().int(),
            withinBudget: z.boolean().nullable(),
            budgetGap: z.number().nullable(),
          })
          .nullable(),
        estimateError: z.string().nullable().optional(),
        reason: z.string().nullable(),
        differences: z.array(z.string()),
        confirmedCount: z.number().int(),
        marketFit: z
          .object({
            value: z.number(),
            normalized: z.number(),
            confidence: z.string(),
            groupCount: z.number(),
            marketSegment: z.object({ id: z.number(), name: z.string() }).nullable().optional(),
          })
          .optional(),
        risks: z.array(z.unknown()).optional(),
        strengths: z.array(z.unknown()).optional(),
        crossMarket: z.array(z.unknown()).optional(),
        fixes: z.array(z.unknown()).optional(),
        scoreIfFixed: z.number().nullable().optional(),
        recommendFixed: z.boolean().optional(),
        marketNote: z.string().nullable().optional(),
        citations: z.array(z.number().int()).optional(),
      }),
    ),
    excluded: z.object({ tooFewMatches: z.boolean(), note: z.string().nullable() }),
  })
  .openapi('AiSuggestionsResult');
