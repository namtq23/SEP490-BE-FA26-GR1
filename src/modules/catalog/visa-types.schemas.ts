import { z } from '../../docs/zod.js';

export const VisaTypeItemSchema = z
  .object({
    id: z.number().int(),
    code: z.string(),
    name: z.string(),
    description: z.string().nullable(),
    /** Số dịch vụ visa đang dùng loại này; FE chặn xoá khi > 0. */
    usageCount: z.number().int(),
  })
  .openapi('VisaTypeItem');

const fields = z.object({
  code: z
    .string()
    .trim()
    .regex(/^[A-Z0-9_-]{1,50}$/, 'Mã gồm chữ hoa, số, gạch dưới, gạch ngang')
    .openapi({ example: 'APPROVAL_LETTER' }),
  name: z.string().trim().min(1).max(100).openapi({ example: 'Công văn nhập cảnh' }),
  description: z
    .string()
    .trim()
    .max(1000)
    .nullish()
    .transform((v) => (v ? v : null)),
});

export const CreateVisaTypeBodySchema = fields.strict().openapi('CreateVisaTypeBody');
export const UpdateVisaTypeBodySchema = fields.partial().strict().openapi('UpdateVisaTypeBody');
export type CreateVisaTypeBody = z.output<typeof CreateVisaTypeBodySchema>;
export type UpdateVisaTypeBody = z.output<typeof UpdateVisaTypeBodySchema>;
