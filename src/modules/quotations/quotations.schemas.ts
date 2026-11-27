import { currencyCode, isoDate, money } from '../../docs/common.schemas.js';
import { z } from '../../docs/zod.js';
import { PaginationQuerySchema, paginatedSchema } from '../../shared/http/pagination.js';
import { GroupStatusSchema } from '../group-operations/group-status.schemas.js';
import { PaxTierSchema, QuotationItemSchema, QuotationTermSchema } from './quotation-items.schemas.js';

const date = () => z.string().openapi({ format: 'date' });
const dateTime = () => z.string().nullable().openapi({ format: 'date-time' });

export const QuotationStatusSchema = z
  .enum(['DRAFT', 'READY', 'SENT', 'UNDER_REVIEW', 'CONFIRMED', 'CANCELLED', 'ARCHIVED'])
  .openapi('QuotationStatus');

/** Duyệt trước khi gửi — chỉ với Sale không có quyền `quotation.send_direct`. */
export const QuotationApprovalStatusSchema = z
  .enum(['NONE', 'PENDING', 'APPROVED', 'REJECTED'])
  .openapi('QuotationApprovalStatus');

export const QuotationSchema = z
  .object({
    id: z.number().int(),
    quotationNumber: z.string(),
    versionNumber: z.number().int(),
    versionReason: z.string().nullable(),
    appliedVersionId: z.number().int().nullable(),
    appliedVersionNumber: z.number().int().nullable(),
    status: QuotationStatusSchema,
    groupId: z.number().int().nullable().openapi({ description: 'Đoàn tạo khi khách xác nhận báo giá' }),
    groupStatus: GroupStatusSchema.nullable(),
    approvalStatus: QuotationApprovalStatusSchema,
    tourId: z.number().int(),
    tourName: z.string(),
    partnerAgentId: z.number().int(),
    partnerName: z.string(),
    marketSegmentId: z.number().int(),
    createdBy: z.number().int(),
    createdByName: z.string().openapi({ description: 'Họ tên người tạo báo giá (Sale)' }),
    startDate: date(),
    endDate: date(),
    payingGuestCount: z.number().int(),
    focGuestCount: z.number().int(),
    currencyCode: z.string(),
    exchangeRateBaseCurrency: z.string(),
    exchangeRate: z.number(),
    markupPercent: z.number().nullable(),
    isNoShopping: z.boolean(),
    supplierFocToCustomer: z.boolean().openapi({
      description:
        'true = FOC NCC trừ cả vào số lượng tính bán (lợi ích chuyển cho khách); false = chỉ giảm vốn',
    }),
    totalCostAmount: z.number(),
    totalAmount: z.number(),
    pricePerPerson: z.number(),
    singleRoomSupplement: z.number().nullable(),
    validUntil: date(),
    pricingDate: date().openapi({ description: 'Mốc xét "đặt trước N ngày" (ngày tạo bản gốc), chỉ đọc' }),
    createdAt: z.string().openapi({ format: 'date-time' }),
    sentAt: dateTime(),
    confirmedAt: dateTime(),
    cancelledAt: dateTime(),
    cancelReason: z.string().nullable(),
    statusReason: z.string().nullable(),
    archivedAt: dateTime(),
    deletedAt: dateTime(),
  })
  .openapi('Quotation');
export const QuotationPageSchema = paginatedSchema(QuotationSchema, 'QuotationPage');

export const QuotationHistorySchema = z
  .object({
    latestVersionId: z.number().int().nullable(),
    appliedVersionId: z.number().int().nullable(),
    versions: z.array(
      z.object({
        id: z.number().int(),
        versionNumber: z.number().int(),
        versionReason: z.string().nullable(),
        status: QuotationStatusSchema,
        createdAt: z.string(),
        sentAt: dateTime(),
        confirmedAt: dateTime(),
        archivedAt: dateTime(),
        createdBy: z.number().int(),
        createdByName: z.string(),
        totalAmount: z.number(),
        currencyCode: z.string(),
      }),
    ),
  })
  .openapi('QuotationHistory');

/** Một lần đổi trạng thái (từ bbk_travel.quotation_status_history, mới nhất trước). */
export const QuotationStatusEventSchema = z
  .object({
    id: z.number().int(),
    fromStatus: z.string().nullable(),
    toStatus: z.string(),
    reason: z.string().nullable(),
    changedBy: z.number().int().nullable(),
    changedByName: z.string().nullable(),
    changedAt: z.string().openapi({ format: 'date-time' }),
  })
  .openapi('QuotationStatusEvent');

export const OptionWithTotalsSchema = z
  .object({
    id: z.number().int(),
    code: z.string(),
    name: z.string(),
    isSelected: z.boolean(),
    totalCostAmount: z.number(),
    totalAmount: z.number(),
    pricePerPerson: z.number(),
    itemIds: z.array(z.number().int()),
  })
  .openapi('QuotationOptionWithTotals');

export const DailyTotalSchema = z
  .object({
    dayNumber: z.number().int().nullable().openapi({ description: 'null = dòng không gắn ngày lịch trình' }),
    title: z.string().nullable(),
    totalCostAmount: z.number(),
    totalAmount: z.number(),
  })
  .openapi('QuotationDailyTotal');

export const QuotationDetailSchema = QuotationSchema.extend({
  sourceTourId: z.number().int().nullable(),
  unpricedItemIds: z.array(z.number().int()),
  invalidPriceItemIds: z.array(z.number().int()),
  itinerary: z.array(
    z.object({
      dayNumber: z.number().int(),
      title: z.string().nullable(),
      description: z.string().nullable(),
      administrativeAreaId: z.number().int().nullable(),
      areaName: z.string().nullable(),
      nights: z.number().int(),
    }),
  ),
  items: z.array(QuotationItemSchema),
  options: z.array(OptionWithTotalsSchema),
  dailyTotals: z.array(DailyTotalSchema),
  paxTiers: z.array(PaxTierSchema),
  terms: z.array(QuotationTermSchema),
}).openapi('QuotationDetail');

export const QuotationListQuerySchema = PaginationQuerySchema.extend({
  status: QuotationStatusSchema.optional(),
  approvalStatus: QuotationApprovalStatusSchema.optional().openapi({
    description: 'Lọc theo trạng thái duyệt, vd PENDING = hàng chờ duyệt của Quản lý',
  }),
  partnerAgentId: z.coerce.number().int().positive().optional(),
  startDateFrom: isoDate().optional(),
  startDateTo: isoDate().optional(),
  createdBy: z
    .union([z.literal('me'), z.coerce.number().int().positive()])
    .optional()
    .openapi({ description: 'Id người tạo hoặc "me"', example: 'me' }),
  access: z
    .literal('mine')
    .optional()
    .openapi({ description: '"mine" = báo giá tôi tạo hoặc được cấp quyền cùng sửa' }),
  search: z.string().trim().min(1).optional().openapi({ description: 'Tìm theo số báo giá' }),
});
export type QuotationListQuery = z.output<typeof QuotationListQuerySchema>;

const headerFields = z.object({
  tourId: z.number().int().positive(),
  partnerAgentId: z.number().int().positive(),
  marketSegmentId: z.number().int().positive(),
  startDate: isoDate(),
  endDate: isoDate().openapi({ example: '2026-12-14' }),
  payingGuestCount: z.number().int().positive().openapi({ example: 20 }),
  focGuestCount: z.number().int().min(0).default(0).openapi({ example: 1 }),
  currencyCode: currencyCode(),
  exchangeRateBaseCurrency: currencyCode().default('VND').openapi({ example: 'VND' }),
  /** USD/VND: bỏ qua — hệ thống lấy tỷ giá của kỳ Tổng quản cấu hình vào ngày lập. Cặp tiền khác: bắt buộc. */
  exchangeRate: z.number().positive().optional().openapi({
    description: 'Chỉ dùng cho cặp tiền khác USD/VND; USD/VND lấy theo Cấu hình › Tỷ giá',
    example: 26000,
  }),
  markupPercent: z.number().min(0).nullish().openapi({ example: 15 }),
  isNoShopping: z.boolean().default(false),
  supplierFocToCustomer: z
    .boolean()
    .default(false)
    .openapi({ description: 'FOC NCC chuyển thành giảm giá bán: SL tính bán = SL − FOC NCC' }),
  singleRoomSupplement: money().nullish(),
  validUntil: isoDate().openapi({ example: '2026-11-30' }),
});
const endAfterStart = (v: { startDate?: string; endDate?: string }) =>
  !v.startDate || !v.endDate || v.startDate <= v.endDate;
const endMessage = { message: 'endDate phải >= startDate', path: ['endDate'] };

export const CreateQuotationBodySchema = headerFields
  .extend({
    quotationNumber: z
      .string()
      .trim()
      .min(1)
      .max(100)
      .optional()
      .openapi({ description: 'Bỏ trống để hệ thống tự sinh', example: 'BG-2026-0142' }),
  })
  .refine(endAfterStart, endMessage)
  .openapi('CreateQuotationBody');
export type CreateQuotationBody = z.output<typeof CreateQuotationBodySchema>;

/** Tỷ giá chốt khi lập báo giá, seller không sửa (gửi kèm thì bị bỏ qua). */
export const UpdateQuotationBodySchema = headerFields
  .omit({ exchangeRate: true, exchangeRateBaseCurrency: true })
  .partial()
  .extend({
    focGuestCount: z.number().int().min(0).optional(),
    isNoShopping: z.boolean().optional(),
    supplierFocToCustomer: z.boolean().optional(),
  })
  .refine(endAfterStart, endMessage)
  .openapi('UpdateQuotationBody');
export type UpdateQuotationBody = z.output<typeof UpdateQuotationBodySchema>;

export const CancelQuotationBodySchema = z
  .object({ reason: z.string().trim().min(1).max(2000).openapi({ example: 'Đối tác huỷ đoàn' }) })
  .openapi('CancelQuotationBody');

export const ReviewQuotationBodySchema = z
  .object({
    reason: z.string().trim().min(1).max(2000).openapi({ example: 'Đối tác muốn thương lượng lại giá' }),
  })
  .openapi('ReviewQuotationBody');

export const CreateVersionBodySchema = z
  .object({
    reason: z
      .string()
      .trim()
      .min(1)
      .max(2000)
      .optional()
      .openapi({ description: 'Lý do nội bộ tạo phiên bản mới' }),
    validUntil: isoDate()
      .optional()
      .openapi({ description: 'Hạn báo giá của phiên bản mới (mặc định giữ như bản cũ)' }),
  })
  .default({})
  .openapi('CreateQuotationVersionBody');

export const CreateCostEstimateBodySchema = z
  .object({
    estimateNumber: z
      .string()
      .trim()
      .min(1)
      .max(50)
      .optional()
      .openapi({ description: 'Mặc định DT-<số BG>-v<phiên bản>' }),
    versionNumber: z.number().int().positive().default(1),
  })
  .default({ versionNumber: 1 })
  .openapi('CreateCostEstimateBody');

export const CostEstimateSummarySchema = z
  .object({
    id: z.number().int(),
    estimateNumber: z.string(),
    quotationId: z.number().int(),
    quotationOptionId: z.number().int().nullable(),
    currencyCode: z.string(),
    estimatedReceipts: z.number(),
    estimatedCost: z.number(),
    estimatedDifference: z.number(),
  })
  .openapi('CostEstimateSummary');

export const SnapshotResponseSchema = z
  .object({
    final: z
      .boolean()
      .openapi({ description: 'true = bản đã gửi khách (export_snapshot), false = bản xem trước' }),
    sentAt: dateTime(),
    snapshot: z.record(z.string(), z.unknown()).nullable(),
  })
  .openapi('QuotationSnapshot');
