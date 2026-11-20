import { currencyCode, isoDate, money } from '../../docs/common.schemas.js';
import { z } from '../../docs/zod.js';
import { PaginationQuerySchema, paginatedSchema } from '../../shared/http/pagination.js';
import { PaxTierSchema, QuotationItemSchema, QuotationTermSchema } from './quotation-items.schemas.js';

const date = () => z.string().openapi({ format: 'date' });
const dateTime = () => z.string().nullable().openapi({ format: 'date-time' });

export const QuotationStatusSchema = z
  .enum(['DRAFT', 'READY', 'SENT', 'UNDER_REVIEW', 'CONFIRMED', 'CANCELLED', 'ARCHIVED'])
  .openapi('QuotationStatus');

export const QuotationSchema = z
  .object({
    id: z.number().int(),
    quotationNumber: z.string(),
    versionNumber: z.number().int(),
    status: QuotationStatusSchema,
    tourId: z.number().int(),
    tourName: z.string(),
    partnerAgentId: z.number().int(),
    partnerName: z.string(),
    marketSegmentId: z.number().int(),
    createdBy: z.number().int(),
    startDate: date(),
    endDate: date(),
    payingGuestCount: z.number().int(),
    focGuestCount: z.number().int(),
    currencyCode: z.string(),
    exchangeRateBaseCurrency: z.string(),
    exchangeRate: z.number(),
    markupPercent: z.number().nullable(),
    isNoShopping: z.boolean(),
    totalCostAmount: z.number(),
    totalAmount: z.number(),
    pricePerPerson: z.number(),
    singleRoomSupplement: z.number().nullable(),
    validUntil: date(),
    createdAt: z.string().openapi({ format: 'date-time' }),
    sentAt: dateTime(),
    confirmedAt: dateTime(),
    cancelledAt: dateTime(),
    cancelReason: z.string().nullable(),
    statusReason: z.string().nullable().openapi({
      description:
        'Lý do của trạng thái hiện tại (vì sao báo giá đang ở trạng thái này)',
      example: 'Đối tác đang so sánh vối 2 nhà cung cấp khác, hạn trả lỡi 25/11.',
    }),
    archivedAt: dateTime(),
    deletedAt: dateTime(),
  })
  .openapi('Quotation');
export const QuotationPageSchema = paginatedSchema(QuotationSchema, 'QuotationPage');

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
  partnerAgentId: z.coerce.number().int().positive().optional(),
  startDateFrom: isoDate().optional(),
  startDateTo: isoDate().optional(),
  createdBy: z
    .union([z.literal('me'), z.coerce.number().int().positive()])
    .optional()
    .openapi({ description: 'Id người tạo hoặc "me"', example: 'me' }),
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
  exchangeRateBaseCurrency: currencyCode().openapi({ example: 'VND' }),
  exchangeRate: z
    .number()
    .positive()
    .openapi({ description: 'Số đơn vị tiền cơ sở / 1 đơn vị tiền báo giá', example: 26000 }),
  markupPercent: z.number().min(0).nullish().openapi({ example: 15 }),
  isNoShopping: z.boolean().default(false),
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

export const UpdateQuotationBodySchema = headerFields
  .partial()
  .extend({ focGuestCount: z.number().int().min(0).optional(), isNoShopping: z.boolean().optional() })
  .refine(endAfterStart, endMessage)
  .openapi('UpdateQuotationBody');
export type UpdateQuotationBody = z.output<typeof UpdateQuotationBodySchema>;

export const CancelQuotationBodySchema = z
  .object({ reason: z.string().trim().min(1).max(2000).openapi({ example: 'Đối tác huỷ đoàn' }) })
  .openapi('CancelQuotationBody');

/** Lý do kèm theo khi gửi / chuyển sang xem xét / xác nhận (không bắt buộc). */
const optionalReason = (example: string) =>
  z
    .object({
      reason: z.string().trim().min(1).max(2000).optional().openapi({ example }),
    })
    .default({});

export const SendQuotationBodySchema = optionalReason(
  'Gửi bản chào giá lần đầu cho đối tác.',
).openapi('SendQuotationBody');

export const ReviewQuotationBodySchema = optionalReason(
  'Đối tác đang so sánh vối 2 nhà cung cấp khác, hạn trả lỡi 25/11.',
).openapi('ReviewQuotationBody');

export const ConfirmQuotationBodySchema = optionalReason(
  'Đối tác đồng ý phương án A sau khi xem xét.',
).openapi('ConfirmQuotationBody');

export const QuotationStatusHistorySchema = z
  .object({
    id: z.number().int(),
    fromStatus: QuotationStatusSchema.nullable().openapi({ description: 'null = lúc tạo báo giá' }),
    toStatus: QuotationStatusSchema,
    reason: z.string().nullable(),
    changedBy: z.number().int().nullable(),
    changedByName: z.string().nullable(),
    changedAt: z.string().openapi({ format: 'date-time' }),
  })
  .openapi('QuotationStatusHistory');
export const QuotationStatusHistoryListSchema = z
  .array(QuotationStatusHistorySchema)
  .openapi('QuotationStatusHistoryList');

export const CreateVersionBodySchema = z
  .object({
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
