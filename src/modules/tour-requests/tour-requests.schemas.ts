import { PaginationQuerySchema, paginatedSchema } from '../../shared/http/pagination.js';
import { isoDate } from '../../docs/common.schemas.js';
import { z } from '../../docs/zod.js';

const code = z
  .string()
  .trim()
  .min(1, 'Nhập mã yêu cầu')
  .max(50)
  .regex(/^[a-zA-Z0-9_-]+$/, 'Mã chỉ gồm chữ, số, gạch ngang hoặc gạch dưới')
  .transform((v) => v.toUpperCase());
const guests = z.number().int().min(0).max(10000).nullable().optional();
const text = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .nullable()
    .optional()
    .transform((v) => v || null);

const base = z.strictObject({
  partnerAgentId: z.number().int().positive(),
  requestCode: code,
  startDate: isoDate().nullable().optional(),
  adultCount: guests,
  childCount: guests,
  requirements: text(2000),
});

export const TourRequestInputSchema = base
  .refine(
    (v) => (v.adultCount ?? 0) + (v.childCount ?? 0) > 0,
    'Cần ít nhất một khách (người lớn hoặc trẻ em).',
  )
  .openapi('TourRequestInput');

/** Sửa từng phần: chỉ gửi trường cần đổi, không gửi thì giữ nguyên. */
export const TourRequestUpdateSchema = base
  .partial()
  .refine((v) => Object.values(v).some((value) => value !== undefined), 'Cần ít nhất một trường để cập nhật.')
  .openapi('TourRequestUpdate');

export const TourRequestQuerySchema = PaginationQuerySchema.extend({
  /** Tìm theo mã yêu cầu, mã hoặc tên đối tác. */
  search: z.string().trim().max(255).optional(),
  partnerAgentId: z.coerce.number().int().positive().optional(),
}).openapi('TourRequestQuery');

export const TourRequestSchema = z
  .object({
    id: z.number().int(),
    partnerAgentId: z.number().int(),
    partnerCode: z.string(),
    partnerName: z.string(),
    requestCode: z.string(),
    startDate: z.string().nullable(),
    adultCount: z.number().int().nullable(),
    childCount: z.number().int().nullable(),
    /** adultCount + childCount — số khách để gợi ý khi lập tour / báo giá. */
    guestCount: z.number().int(),
    requirements: z.string().nullable(),
    createdAt: z.string().openapi({ description: 'ISO 8601' }),
    /** Số tour đã tạo từ yêu cầu này (giữ để bảo toàn lịch sử, chặn xoá). */
    tourCount: z.number().int(),
    /** Tour mới nhất tạo từ yêu cầu (null = chưa lập tour). */
    latestTourId: z.number().int().nullable(),
  })
  .openapi('TourRequest');

export const TourRequestPageSchema = paginatedSchema(TourRequestSchema, 'TourRequestPage');

export type TourRequestInput = z.output<typeof TourRequestInputSchema>;
export type TourRequestUpdate = z.output<typeof TourRequestUpdateSchema>;
export type TourRequestQuery = z.output<typeof TourRequestQuerySchema>;
