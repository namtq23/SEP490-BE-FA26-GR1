import { isoDate } from '../../docs/common.schemas.js';
import { z } from '../../docs/zod.js';

/** Danh mục sự kiện cho điều kiện `event` của quy tắc giá (docs/specs/spec-be-rul/endpoints.md §2). */

const RangeSchema = z
  .object({ from: isoDate(), to: isoDate() })
  .refine((r) => r.from <= r.to, { path: ['to'], message: 'Ngày kết thúc phải sau ngày bắt đầu' });

const ranges = z
  .array(RangeSchema)
  .min(1)
  .max(50)
  .refine((list) => new Set(list.map((r) => r.from)).size === list.length, {
    message: 'Hai khoảng ngày trùng ngày bắt đầu',
  });

export const PricingEventSchema = z
  .object({
    id: z.number().int(),
    code: z.string(),
    name: z.string(),
    disabled: z.boolean(),
    ranges: z.array(z.object({ from: z.string(), to: z.string() })),
  })
  .openapi('PricingEvent');
export type PricingEventDto = z.output<typeof PricingEventSchema>;

export const CreatePricingEventBodySchema = z
  .object({
    code: z
      .string()
      .trim()
      .regex(/^[a-z0-9-]{2,30}$/, 'Mã 2–30 ký tự a-z, 0-9, gạch ngang')
      .openapi({ example: 'tet' }),
    name: z.string().trim().min(1).max(150).openapi({ example: 'Tết Nguyên đán' }),
    ranges,
  })
  .openapi('CreatePricingEventBody');
export type CreatePricingEventBody = z.output<typeof CreatePricingEventBodySchema>;

export const UpdatePricingEventBodySchema = z
  .object({
    name: z.string().trim().min(1).max(150).optional(),
    disabled: z.boolean().optional(),
    ranges: ranges.optional().openapi({ description: 'Thay toàn bộ khoảng ngày' }),
  })
  .openapi('UpdatePricingEventBody');
export type UpdatePricingEventBody = z.output<typeof UpdatePricingEventBodySchema>;

export const PricingEventListQuerySchema = z.object({
  includeDisabled: z
    .enum(['true', 'false'])
    .optional()
    .transform((v) => v === 'true'),
});
