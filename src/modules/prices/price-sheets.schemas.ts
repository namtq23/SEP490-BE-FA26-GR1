import { isoDate } from '../../docs/common.schemas.js';
import { z } from '../../docs/zod.js';
import { PaginationQuerySchema, paginatedSchema } from '../../shared/http/pagination.js';
import { MenuItemsSchema } from '../dining/menu-items.js';

const id = () => z.number().int().positive();
const money = () => z.number().min(0).nullable();
const dateTime = () => z.string().openapi({ format: 'date-time' });
const documentUrl = () =>
  z
    .string()
    .trim()
    .url()
    .or(z.literal(''))
    .nullable()
    .transform((v) => v || null)
    .optional();

export const PriceSheetServiceTypeSchema = z
  .enum(['hotel', 'vehicle', 'restaurant', 'attraction', 'visa'])
  .openapi('PriceSheetServiceType');

export const PriceSheetStatusSchema = z
  .enum(['DRAFT', 'PENDING', 'APPROVED', 'RETURNED', 'EXPIRED'])
  .openapi('PriceSheetStatus');

export const ReturnReasonSchema = z
  .enum(['wrong_price', 'missing_surcharge', 'wrong_segment', 'other'])
  .openapi('PriceSheetReturnReason');

export const ApprovalActionSchema = z
  .enum([
    'created',
    'copied',
    'imported',
    'edited',
    'submitted',
    'resubmitted',
    'returned',
    'approved',
    'new_version',
    'expired',
  ])
  .openapi('PriceSheetApprovalAction');

// ---------------- Bảng giá (header) ----------------
export const PriceSheetSchema = z
  .object({
    id: id(),
    supplierId: id(),
    priceContractId: id(),
    /**
     * Phụ lục offer mà bảng giá này thuộc về (BE-PRC-29). NULL = bảng giá của chính HĐ như trước;
     * HĐ nguyên tắc thì mỗi đợt NCC chào giá là một phụ lục offer riêng, không phải HĐ mới.
     */
    contractAddendumId: id().nullable(),
    seasonId: id(),
    serviceType: PriceSheetServiceTypeSchema,
    currencyCode: z.string(),
    /** File bảng giá NCC gửi về (Cloudinary) — xem cạnh ma trận khi nhập giá. */
    documentUrl: z.string().nullable(),
    version: z.number().int(),
    previousVersionId: id().nullable(),
    // Hiển thị 'EXPIRED' khi APPROVED nhưng effectiveTo < hôm nay, không đổi cột lưu trong DB.
    status: PriceSheetStatusSchema,
    createdBy: id(),
    createdAt: dateTime(),
    updatedAt: dateTime(),
    submittedBy: id().nullable(),
    submittedAt: dateTime().nullable(),
    approvedBy: id().nullable(),
    approvedAt: dateTime().nullable(),
    effectiveFrom: isoDate().nullable(),
    effectiveTo: isoDate().nullable(),
    approvalNote: z.string().nullable(),
    returnReason: ReturnReasonSchema.nullable(),
    returnNote: z.string().nullable(),
    returnBy: id().nullable(),
    returnAt: dateTime().nullable(),
  })
  .openapi('PriceSheet');
export type PriceSheetDto = z.output<typeof PriceSheetSchema>;

export const PriceSheetListItemSchema = z
  .object({
    sheet: PriceSheetSchema,
    supplierName: z.string(),
    supplierCode: z.string(),
    supplierCountryId: id().nullable(),
    contractCode: z.string(),
    contractStatus: z.enum(['UPCOMING', 'ACTIVE', 'EXPIRING', 'EXPIRED']),
    /** Nhãn đợt offer (`PL-02 · v3`) nếu bảng giá thuộc phụ lục của HĐ nguyên tắc. */
    addendumLabel: z.string().nullable(),
    seasonName: z.string(),
    progress: z.object({ filled: z.number().int(), total: z.number().int() }),
  })
  .openapi('PriceSheetListItem');

export const PriceSheetListQuerySchema = PaginationQuerySchema.extend({
  status: PriceSheetStatusSchema.optional(),
  serviceType: PriceSheetServiceTypeSchema.optional(),
  seasonId: z.coerce.number().int().positive().optional(),
  supplierId: z.coerce.number().int().positive().optional(),
  search: z.string().trim().min(1).optional(),
});
export type PriceSheetListQuery = z.output<typeof PriceSheetListQuerySchema>;

export const PriceSheetListPageSchema = paginatedSchema(PriceSheetListItemSchema, 'PriceSheetListPage');

export const CreatePriceSheetBodySchema = z
  .object({
    supplierId: id(),
    contractId: id(),
    /** Nhập giá cho một phụ lục offer của HĐ nguyên tắc; bỏ trống = bảng giá của chính HĐ. */
    addendumId: id().nullish(),
    seasonId: id(),
    documentUrl: documentUrl(),
    contractDocumentUrl: documentUrl(),
  })
  .openapi('CreatePriceSheetBody');
export type CreatePriceSheetBody = z.output<typeof CreatePriceSheetBodySchema>;

/** Chỉ sửa được phần đầu trang của bảng giá; chuỗi rỗng = bỏ file đã gắn. */
export const UpdatePriceSheetBodySchema = z
  .object({
    documentUrl: documentUrl(),
    contractDocumentUrl: documentUrl(),
  })
  .openapi('UpdatePriceSheetBody');
export type UpdatePriceSheetBody = z.output<typeof UpdatePriceSheetBodySchema>;

// ---------------- Ô giá ----------------
export const PriceSheetCellSchema = z
  .object({
    id: id(),
    priceSheetId: id(),
    /** NULL = áp mọi thị trường — bảng giá nhà hàng không chia phân khúc (migration 0017). */
    marketSegmentId: id().nullable(),
    roomTypeId: id().nullable(),
    vehicleRouteId: id().nullable(),
    vehicleTypeId: id().nullable(),
    visaServiceId: id().nullable(),
    menuPackageId: id().nullable(),
    ticketTypeId: id().nullable(),
    serviceItemId: id().nullable(),
    commonPrice: money(),
    offerPrice: money(),
    singleSupplement: money(),
    focPaidQuantity: z.number().int().positive().nullable(),
    focFreeQuantity: z.number().int().positive().nullable(),
    extraKmPrice: money(),
    note: z.string().nullable(),
    updatedAt: dateTime(),
  })
  .openapi('PriceSheetCell');
export type PriceSheetCellDto = z.output<typeof PriceSheetCellSchema>;

export const PriceSheetCellPatchSchema = z
  .object({
    /** Bỏ trống/null cho bảng giá nhà hàng; các loại khác bắt buộc có (BE kiểm theo service_type). */
    marketSegmentId: id().nullish(),
    // Mục dịch vụ (room_type/vehicle_route/...) — BE tự suy ra đúng cột FK theo service_type của sheet.
    serviceItemId: id(),
    vehicleTypeId: id().nullish(),
    commonPrice: money().optional(),
    offerPrice: money().optional(),
    singleSupplement: money().optional(),
    focPaidQuantity: z.number().int().positive().nullable().optional(),
    focFreeQuantity: z.number().int().positive().nullable().optional(),
    extraKmPrice: money().optional(),
    note: z.string().nullable().optional(),
  })
  .openapi('PriceSheetCellPatch');
export type PriceSheetCellPatch = z.output<typeof PriceSheetCellPatchSchema>;

export const SaveCellsBodySchema = z
  .object({
    patches: z.array(PriceSheetCellPatchSchema).min(1),
    meta: z
      .object({
        action: z.enum(['edited', 'copied', 'imported']).default('edited'),
        sourceSeasonId: id().optional(),
        /** Bảng giá nguồn khi sao chép — BE chặn nếu không thuộc cùng nhà cung cấp. */
        sourceSheetId: id().optional(),
        percent: z.number().optional(),
      })
      .optional(),
  })
  .openapi('SavePriceSheetCellsBody');
export type SaveCellsBody = z.output<typeof SaveCellsBodySchema>;

// ---------------- Mục dịch vụ của NCC (hàng ma trận) ----------------
export const PriceSheetItemSchema = z
  .object({
    id: id(),
    serviceType: PriceSheetServiceTypeSchema,
    name: z.string(),
    bedType: z.string().nullable().optional(),
    isRoh: z.boolean().optional(),
    maxOccupancy: z.number().int().nullable().optional(),
    origin: z.string().nullable().optional(),
    destination: z.string().nullable().optional(),
    distanceKm: z.number().nullable().optional(),
    standardHours: z.number().nullable().optional(),
    mealType: z.string().nullable().optional(),
    menuContent: z.string().nullable().optional(),
    minimumGuests: z.number().int().nullable().optional(),
    menuItems: MenuItemsSchema.nullable().optional(),
    visitorCategory: z.string().nullable().optional(),
    eligibilityConditions: z.string().nullable().optional(),
    country: z.string().nullable().optional(),
    processingDays: z.number().int().nullable().optional(),
    serviceLevel: z.string().nullable().optional(),
    serviceLocation: z.string().nullable().optional(),
    visaTypeId: id().nullable().optional(),
  })
  .openapi('PriceSheetItem');
export type PriceSheetItemDto = z.output<typeof PriceSheetItemSchema>;

export const PriceSheetHistorySchema = z
  .object({
    id: id(),
    priceSheetId: id(),
    action: ApprovalActionSchema,
    actorId: id(),
    at: dateTime(),
    note: z.string().nullable(),
    reason: ReturnReasonSchema.nullable(),
    cellCount: z.number().int().nullable(),
    sourceSeasonId: id().nullable(),
    percent: z.number().nullable(),
    effectiveFrom: isoDate().nullable(),
    effectiveTo: isoDate().nullable(),
  })
  .openapi('PriceSheetHistoryEntry');

export const PriceSheetDetailSchema = z
  .object({
    sheet: PriceSheetSchema,
    items: z.array(PriceSheetItemSchema),
    segments: z.array(
      z.object({ id: id(), code: z.string(), name: z.string(), sortOrder: z.number().int() }),
    ),
    cells: z.array(PriceSheetCellSchema),
    previous: z
      .object({ sheet: PriceSheetSchema, seasonId: id(), cells: z.array(PriceSheetCellSchema) })
      .nullable(),
    history: z.array(PriceSheetHistorySchema),
    // Tên đầy đủ của người liên quan (tạo/gửi/duyệt/trả, lịch sử), khoá là id dạng chuỗi.
    people: z.record(z.string(), z.string()),
  })
  .openapi('PriceSheetDetail');

/** Một đợt offer của HĐ nguyên tắc: phụ lục + bảng giá của nó, để so sánh giữa các version. */
export const AddendumSheetSchema = z
  .object({
    sheetId: id(),
    seasonId: id(),
    seasonName: z.string(),
    version: z.number().int(),
    addendumId: id(),
    addendumNumber: z.string(),
    addendumKind: z.string(),
    addendumVersion: z.number().int(),
    validFrom: isoDate(),
    validTo: isoDate(),
    status: PriceSheetStatusSchema,
    cellCount: z.number().int(),
  })
  .openapi('PriceSheetAddendumSheet');

export const CopySourceSchema = z
  .object({
    sheetId: id(),
    seasonId: id(),
    seasonName: z.string(),
    contractId: id(),
    contractCode: z.string(),
    /** Nhãn phụ lục offer (`PL-02 · v3`) nếu bảng giá thuộc phụ lục — để phân biệt khi so sánh. */
    addendumLabel: z.string().nullable(),
    version: z.number().int(),
    status: PriceSheetStatusSchema,
    cellCount: z.number().int(),
  })
  .openapi('PriceSheetCopySource');
