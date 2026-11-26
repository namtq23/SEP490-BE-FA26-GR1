import { z } from '../../docs/zod.js';

export const ApprovalActionSchema = z
  .enum(['SUBMIT', 'WITHDRAW', 'APPROVE', 'REJECT', 'RESET'])
  .openapi('QuotationApprovalAction');

export const ApproveQuotationBodySchema = z
  .object({ comment: z.string().trim().max(2000).optional() })
  .openapi('ApproveQuotationBody');
export type ApproveQuotationBody = z.output<typeof ApproveQuotationBodySchema>;

export const RejectQuotationBodySchema = z
  .object({ comment: z.string().trim().min(1, 'Nhập lý do trả về').max(2000) })
  .openapi('RejectQuotationBody');
export type RejectQuotationBody = z.output<typeof RejectQuotationBodySchema>;

export const QuotationApprovalEventSchema = z
  .object({
    id: z.number().int(),
    action: ApprovalActionSchema.describe('RESET = tự huỷ duyệt vì bản đã duyệt bị sửa'),
    comment: z.string().nullable(),
    actorId: z.number().int().nullable(),
    actorName: z.string().nullable(),
    at: z.string().openapi({ format: 'date-time' }),
  })
  .openapi('QuotationApprovalEvent');
export type QuotationApprovalEventDto = z.output<typeof QuotationApprovalEventSchema>;
