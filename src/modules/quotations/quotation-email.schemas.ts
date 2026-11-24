import { z } from '../../docs/zod.js';

const Language = z.enum(['vi', 'en']);

/** UC-Q09: thân yêu cầu gửi báo giá qua email. */
export const SendQuotationEmailBodySchema = z
  .object({
    to: z.email().max(255).describe('Người nhận; FE điền sẵn email của đối tác'),
    cc: z.array(z.email().max(255)).max(10).default([]),
    language: Language.default('vi'),
    subject: z.string().trim().min(1).max(500).optional().describe('Bỏ trống để dùng tiêu đề mặc định'),
    message: z.string().trim().max(2000).optional().describe('Lời nhắn của Sale, đặt trên phần tóm tắt'),
  })
  .openapi('SendQuotationEmailBody');
export type SendQuotationEmailBody = z.infer<typeof SendQuotationEmailBodySchema>;

export const QuotationEmailPreviewQuerySchema = z.object({ language: Language.default('vi') });

export const QuotationEmailPreviewSchema = z
  .object({
    to: z.string().nullable().describe('Email của đối tác (partner_agent.email); null nếu chưa có'),
    contactName: z.string().nullable(),
    partnerName: z.string(),
    subject: z.string(),
    html: z.string(),
    text: z.string(),
    smtpConfigured: z.boolean().describe('false: máy chủ chưa cấu hình SMTP, gửi email sẽ bị từ chối'),
  })
  .openapi('QuotationEmailPreview');

export const QuotationEmailLogSchema = z
  .object({
    id: z.number().int(),
    quotationId: z.number().int(),
    sentBy: z.number().int(),
    sentByName: z.string(),
    toEmail: z.string(),
    ccEmails: z.array(z.string()),
    subject: z.string(),
    language: Language,
    message: z.string().nullable(),
    markedSent: z.boolean().describe('true: lần gửi này cũng chuyển báo giá sang Đã gửi'),
    sentAt: z.string().describe('ISO 8601'),
  })
  .openapi('QuotationEmailLog');
export type QuotationEmailLogDto = z.infer<typeof QuotationEmailLogSchema>;
