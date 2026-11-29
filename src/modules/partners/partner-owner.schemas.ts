import { z } from '../../docs/zod.js';

const reason = z
  .string()
  .trim()
  .max(1000)
  .nullable()
  .optional()
  .transform((v) => v || null);

/** Gán lần đầu (lý do tuỳ chọn) hoặc chuyển giao (lý do bắt buộc — kiểm tra ở service). */
export const AssignOwnerBodySchema = z
  .strictObject({
    userId: z.number().int().positive(),
    reason,
  })
  .openapi('AssignPartnerOwner');

/** Chuyển toàn bộ mã khách của một sale (vd sale nghỉ việc). */
export const BulkTransferBodySchema = z
  .strictObject({
    fromUserId: z.number().int().positive(),
    toUserId: z.number().int().positive(),
    reason: z.string().trim().min(1, 'Nhập lý do chuyển giao').max(1000),
  })
  .openapi('BulkTransferPartnerOwner');

export const BulkTransferResultSchema = z
  .object({
    transferredCount: z.number().int(),
    sharedQuotationCount: z.number().int(),
  })
  .openapi('BulkTransferPartnerOwnerResult');

const UserRefSchema = z.object({ id: z.number().int(), fullName: z.string() }).nullable();

export const OwnerHistoryEventSchema = z
  .object({
    id: z.number().int(),
    fromUser: UserRefSchema,
    toUser: UserRefSchema,
    reason: z.string().nullable(),
    actor: UserRefSchema,
    createdAt: z.string().openapi({ format: 'date-time' }),
  })
  .openapi('PartnerOwnerHistoryEvent');

export const OwnerCandidateSchema = z
  .object({
    id: z.number().int(),
    employeeCode: z.string(),
    fullName: z.string(),
    /** Số mã khách đang phụ trách. */
    partnerCount: z.number().int(),
  })
  .openapi('PartnerOwnerCandidate');

export type AssignOwnerBody = z.output<typeof AssignOwnerBodySchema>;
export type BulkTransferBody = z.output<typeof BulkTransferBodySchema>;
