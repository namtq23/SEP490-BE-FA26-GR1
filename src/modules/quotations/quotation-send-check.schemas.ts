import { z } from '../../docs/zod.js';

const IssueSchema = z
  .object({
    code: z.string(),
    message: z.string(),
    itemId: z.number().int().optional(),
    itemName: z.string().optional(),
    dayNumber: z.number().int().nullable().optional(),
    data: z.record(z.string(), z.number().nullable()).optional(),
  })
  .openapi('SendCheckIssue');

/** UC-Q03: kết quả kiểm tra trước khi gửi (chỉ đọc). */
export const SendCheckSchema = z
  .object({
    quotationId: z.number().int(),
    canSend: z.boolean().describe('false khi còn mục chặn: POST /send sẽ trả 422'),
    blockers: z.array(IssueSchema).describe('Mọi lý do POST /send sẽ chặn'),
    warnings: z
      .array(IssueSchema)
      .describe('Cảnh báo không chặn gửi (sàn lãi, lệch quy tắc, đêm thiếu khách sạn…)'),
    passes: z.array(z.object({ code: z.string(), message: z.string() })),
  })
  .openapi('QuotationSendCheck');
