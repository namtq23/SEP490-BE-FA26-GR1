import { z } from '../../docs/zod.js';

/**
 * Loại hợp đồng là danh mục cấu hình được (Cấu hình › Loại hợp đồng) chứ không phải enum cứng:
 * bộ phận Lưu trú tự thêm loại mới (HĐ nguyên tắc, phụ lục offer…) mà không cần migration.
 */
export const ContractKindSchema = z
  .object({
    id: z.number().int(),
    code: z.string(),
    name: z.string(),
    description: z.string().nullable(),
    /** Loại dùng cho phụ lục (gắn vào HĐ chính) chứ không phải HĐ độc lập. */
    isAddendum: z.boolean(),
    sortOrder: z.number().int(),
    disabled: z.boolean(),
    /** Số HĐ / phụ lục đang dùng loại này — FE chặn xoá ngay trên giao diện. */
    usageCount: z.number().int(),
  })
  .openapi('ContractKindItem');

const contractKindFields = z.object({
  code: z
    .string()
    .trim()
    .regex(/^[A-Z0-9_]{1,20}$/, 'Mã gồm chữ hoa, số, gạch dưới')
    .openapi({ example: 'PRINCIPLE' }),
  name: z.string().trim().min(1).max(100).openapi({ example: 'Hợp đồng nguyên tắc' }),
  description: z
    .string()
    .trim()
    .max(300)
    .nullish()
    .transform((v) => (v ? v : null)),
  isAddendum: z.boolean().default(false),
});

export const CreateContractKindBodySchema = contractKindFields.openapi('CreateContractKindBody');
export const UpdateContractKindBodySchema = contractKindFields
  .partial()
  .openapi('UpdateContractKindBody');
export const ContractKindStatusBodySchema = z
  .object({ disabled: z.boolean() })
  .openapi('ContractKindStatusBody');

export type CreateContractKindBody = z.output<typeof CreateContractKindBodySchema>;
export type UpdateContractKindBody = z.output<typeof UpdateContractKindBodySchema>;
export type ContractKindStatusBody = z.output<typeof ContractKindStatusBodySchema>;
