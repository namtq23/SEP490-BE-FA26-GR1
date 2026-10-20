import { isoDate } from '../../docs/common.schemas.js';
import { z } from '../../docs/zod.js';
import {
  PriceSheetListItemSchema,
  PriceSheetServiceTypeSchema,
  ReturnReasonSchema,
} from './price-sheets.schemas.js';

const id = () => z.number().int().positive();

export const ApprovalQueueRowSchema = PriceSheetListItemSchema.extend({
  submitterName: z.string(),
  conflictCount: z.number().int(),
}).openapi('ApprovalQueueRow');

export const ApprovalQueueQuerySchema = z.object({
  serviceTypes: z
    .union([PriceSheetServiceTypeSchema, z.array(PriceSheetServiceTypeSchema)])
    .optional()
    .transform((v) => (v === undefined ? undefined : Array.isArray(v) ? v : [v])),
});
export type ApprovalQueueQuery = z.output<typeof ApprovalQueueQuerySchema>;

export const ApproveBodySchema = z
  .object({
    effectiveFrom: isoDate(),
    effectiveTo: isoDate(),
    note: z.string().trim().min(1).optional(),
  })
  .refine((v) => v.effectiveFrom <= v.effectiveTo, {
    message: 'effectiveFrom phải <= effectiveTo',
    path: ['effectiveTo'],
  })
  .openapi('ApprovePriceSheetBody');
export type ApproveBody = z.output<typeof ApproveBodySchema>;

export const ReturnBodySchema = z
  .object({
    reason: ReturnReasonSchema,
    note: z.string().trim().min(1, 'Nhập ghi chú lý do trả về'),
    flaggedCellIds: z.array(id()).default([]),
  })
  .openapi('ReturnPriceSheetBody');
export type ReturnBody = z.output<typeof ReturnBodySchema>;
