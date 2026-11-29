import { z } from '../../docs/zod.js';
import { PaginationQuerySchema, paginatedSchema } from '../../shared/http/pagination.js';

const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .nullable()
    .optional()
    .transform((v) => v || null);
export const PartnerInputSchema = z
  .strictObject({
    code: z
      .string()
      .trim()
      .min(1, 'Nhập mã đối tác')
      .max(50)
      .regex(/^[a-zA-Z0-9_-]+$/, 'Mã chỉ gồm chữ, số, gạch ngang hoặc gạch dưới')
      .transform((v) => v.toUpperCase()),
    name: z.string().trim().min(1, 'Nhập tên đối tác').max(255),
    country: optionalText(100),
    contactName: optionalText(150),
    phone: optionalText(30),
    email: z
      .union([z.email().max(255), z.literal(''), z.null()])
      .optional()
      .transform((v) => v || null),
  })
  .openapi('PartnerInput');
export const PartnerUpdateSchema = PartnerInputSchema.partial()
  .refine((v) => Object.values(v).some((value) => value !== undefined), 'Cần ít nhất một trường để cập nhật.')
  .openapi('PartnerUpdate');
export const PartnerQuerySchema = PaginationQuerySchema.extend({
  search: z.string().trim().max(255).optional(),
  country: z.string().trim().max(100).optional(),
  /** Lọc theo sale phụ trách (người xem tất cả): `me`, `unassigned` hoặc id. Sale luôn chỉ thấy mã của mình. */
  owner: z
    .string()
    .trim()
    .regex(/^(me|unassigned|[1-9][0-9]*)$/, 'owner là me, unassigned hoặc id người dùng')
    .optional(),
}).openapi('PartnerQuery');
export const PartnerSchema = z
  .object({
    id: z.number().int(),
    code: z.string(),
    name: z.string(),
    country: z.string().nullable(),
    contactName: z.string().nullable(),
    phone: z.string().nullable(),
    email: z.string().nullable(),
    /** Sale phụ trách (0055); null = chưa phân công. */
    owner: z.object({ id: z.number().int(), fullName: z.string() }).nullable(),
    quotationCount: z.number().int(),
    requestCount: z.number().int(),
    restrictionCount: z.number().int(),
  })
  .openapi('Partner');
export const PartnerPageSchema = paginatedSchema(PartnerSchema, 'PartnerPage');
export type PartnerInput = z.output<typeof PartnerInputSchema>;
export type PartnerUpdate = z.output<typeof PartnerUpdateSchema>;
export type PartnerQuery = z.output<typeof PartnerQuerySchema>;
