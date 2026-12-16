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

const id = z.number().int().positive();

const base = z.strictObject({
  partnerAgentId: z.number().int().positive(),
  /** Bỏ trống khi tạo → hệ thống tự sinh `YC-<id 5 số>`. */
  requestCode: code.optional(),
  startDate: isoDate().nullable().optional(),
  adultCount: guests,
  childCount: guests,
  requirements: text(2000),
  // BE-AIR-03 — trường cho trợ lý tạo chuyến (đều tuỳ chọn; yêu cầu cũ để trống).
  /** Văn bản saler dán (email/WeChat) — nguồn của kết quả tách. */
  sourceText: z
    .string()
    .trim()
    .max(12000)
    .transform((v) => v || null)
    .nullable()
    .optional(),
  /** Kết quả tách đã được saler duyệt (JSON của POST /ai/tour-requests/parse). */
  extraction: z.record(z.string(), z.unknown()).nullable().optional(),
  endDate: isoDate().nullable().optional(),
  nights: z.number().int().min(0).max(60).nullable().optional(),
  guideCount: z.number().int().min(0).max(1000).nullable().optional(),
  /** Tỉnh/thành của chuyến — gửi thì thay toàn bộ danh sách. */
  areaIds: z.array(id).max(34).optional(),
  starTierId: id.nullable().optional(),
  marketSegmentId: id.nullable().optional(),
  budgetPerPerson: z.number().min(0).max(1e12).nullable().optional(),
  budgetCurrency: z
    .string()
    .trim()
    .regex(/^[A-Za-z]{3}$/, 'Mã tiền tệ gồm 3 chữ cái (vd USD)')
    .transform((v) => v.toUpperCase())
    .nullable()
    .optional(),
});

const datesInOrder = (v: { startDate?: string | null; endDate?: string | null }) =>
  !v.startDate || !v.endDate || v.endDate >= v.startDate;
const DATES_MESSAGE = { message: 'Ngày về phải bằng hoặc sau ngày đi.', path: ['endDate'] };

export const TourRequestInputSchema = base
  .refine(
    (v) => (v.adultCount ?? 0) + (v.childCount ?? 0) > 0,
    'Cần ít nhất một khách (người lớn hoặc trẻ em).',
  )
  .refine(datesInOrder, DATES_MESSAGE)
  .openapi('TourRequestInput');

/** Sửa từng phần: chỉ gửi trường cần đổi, không gửi thì giữ nguyên. */
export const TourRequestUpdateSchema = base
  .partial()
  .refine((v) => Object.values(v).some((value) => value !== undefined), 'Cần ít nhất một trường để cập nhật.')
  .refine(datesInOrder, DATES_MESSAGE)
  .openapi('TourRequestUpdate');

export const TOUR_REQUEST_SORTS = ['newest', 'oldest', 'departure_asc', 'departure_desc'] as const;

export const TourRequestQuerySchema = PaginationQuerySchema.extend({
  /** Tìm theo mã yêu cầu, mã hoặc tên đối tác. */
  search: z.string().trim().max(255).optional(),
  partnerAgentId: z.coerce.number().int().positive().optional(),
  /** Lọc theo phân khúc thị trường của yêu cầu. */
  marketSegmentId: z.coerce.number().int().positive().optional(),
  /** Thứ tự: mới/cũ nhất theo lúc ghi nhận, hoặc theo ngày khởi hành (chưa có ngày xếp cuối). */
  sort: z.enum(TOUR_REQUEST_SORTS).default('newest'),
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
    /** adultCount + childCount — tổng số người (hiển thị). Số khách báo giá chỉ gồm người lớn: trẻ em tính theo % giá đoàn. */
    guestCount: z.number().int(),
    requirements: z.string().nullable(),
    sourceText: z.string().nullable(),
    extraction: z.record(z.string(), z.unknown()).nullable(),
    endDate: z.string().nullable(),
    nights: z.number().int().nullable(),
    guideCount: z.number().int().nullable(),
    starTierId: z.number().int().nullable(),
    marketSegmentId: z.number().int().nullable(),
    budgetPerPerson: z.number().nullable(),
    budgetCurrency: z.string().nullable(),
    /** Tỉnh/thành của chuyến (theo thứ tự saler nhập). */
    areaIds: z.array(z.number().int()),
    areas: z.array(z.object({ id: z.number().int(), name: z.string() })),
    createdAt: z.string().openapi({ description: 'ISO 8601' }),
    /** Đổi mỗi lần sửa — gợi ý chuyến đã lưu chỉ dùng lại khi khớp phiên bản này. */
    updatedAt: z.string().openapi({ description: 'ISO 8601' }),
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
