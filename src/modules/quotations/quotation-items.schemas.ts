import { currencyCode, money } from '../../docs/common.schemas.js';
import { z } from '../../docs/zod.js';
import { ResourceInputSchema } from '../tours/tour-resources.schemas.js';

export const ItemTypeSchema = z.enum(['SERVICE', 'ADJUSTMENT', 'OTHER']).openapi('QuotationItemType');
export const PriceSourceSchema = z.enum(['REPOSITORY', 'ESTIMATE', 'REQUESTED']).openapi('PriceSource');

export const QuotationItemSchema = z
  .object({
    id: z.number().int(),
    dayNumber: z.number().int().nullable(),
    serviceCategory: z.string().nullable(),
    meals: z
      .array(z.string())
      .openapi({ description: 'Bữa dịch vụ đảm nhận: B sáng, L trưa, D tối (UC-T03)' }),
    supplierId: z.number().int().nullable(),
    supplierName: z.string().nullable(),
    supplierNameEn: z.string().nullable().openapi({ description: 'Tên NCC tiếng Anh (bản gửi khách EN)' }),
    supplierNameZh: z
      .string()
      .nullable()
      .openapi({ description: 'Tên NCC tiếng Trung (bản gửi khách 中文)' }),
    nameEn: z.string().nullable().openapi({ description: 'Tên dịch vụ tiếng Anh; null nếu thiếu bản dịch' }),
    nameZh: z
      .string()
      .nullable()
      .openapi({ description: 'Tên dịch vụ tiếng Trung; null nếu thiếu bản dịch' }),
    validFrom: z.string().nullable(),
    validTo: z.string().nullable(),
    contractNumber: z.string().nullable(),
    contractValidTo: z.string().nullable(),
    priceMatchesContext: z.boolean().optional(),
    quotationId: z.number().int(),
    tourItemId: z.number().int().nullable(),
    servicePriceId: z.number().int().nullable(),
    itemOrder: z.number().int(),
    name: z.string(),
    description: z.string().nullable(),
    itemType: ItemTypeSchema,
    priceSource: PriceSourceSchema,
    quantity: z.number(),
    unit: z.string(),
    occurrenceCount: z.number(),
    supplierFocQuantity: z.number(),
    costQuantity: z.number(),
    saleQuantity: z.number(),
    sourceUnitPrice: z.number().nullable(),
    sourceCurrencyCode: z.string().nullable(),
    conversionRate: z.number().nullable(),
    costUnitPrice: z.number().openapi({ description: 'Giá vốn/đv sau quy tắc giá' }),
    baseCostUnitPrice: z.number().openapi({ description: 'Giá vốn/đv trước quy tắc giá' }),
    markupPercent: z.number().nullable().openapi({ description: 'Markup dòng; null khi giá bán MANUAL' }),
    salePriceMode: z.enum(['AUTO', 'MANUAL']),
    focMode: z.enum(['AUTO', 'MANUAL']),
    adjustmentCount: z.number().int().openapi({ description: 'Số quy tắc giá khớp dòng (kể cả đã bỏ áp)' }),
    unitPrice: z.number(),
    currencyCode: z.string(),
    isApplied: z.boolean(),
    costTotalAmount: z.number().nullable().openapi({ description: 'Cột sinh tự động' }),
    totalAmount: z.number().nullable().openapi({ description: 'Cột sinh tự động' }),
    singleRoomCount: z.number().openapi({ description: 'Số phòng đơn của dòng lưu trú (E1-06)' }),
    singleSupplementCost: z
      .number()
      .openapi({ description: 'Phụ thu phòng đơn NET / phòng / đêm (tiền báo giá)' }),
    singleSupplementPrice: z
      .number()
      .openapi({ description: 'Phụ thu phòng đơn bán / phòng / đêm = NET × (1 + markup chung)' }),
    singleSupplementOverride: z
      .number()
      .nullable()
      .openapi({ description: 'Tổng phụ thu phòng đơn của dòng do Sale nhập tay; null = tự tính' }),
    singleSupplementCostTotal: z.number().nullable().openapi({ description: 'Cột sinh tự động' }),
    singleSupplementTotal: z
      .number()
      .nullable()
      .openapi({ description: 'Cột sinh tự động; cộng vào tổng báo giá' }),
    optionIds: z.array(z.number().int()),
    alternatives: z
      .array(z.string())
      .openapi({ description: 'Lựa chọn tương đương in kèm "hoặc tương đương"; không ảnh hưởng giá' }),
  })
  .openapi('QuotationItem');

const qty = () => z.number().min(0);
export const itemFields = z.object({
  meals: z
    .array(z.enum(['B', 'L', 'D']))
    .max(3)
    .optional()
    .openapi({
      description:
        'UC-T03: bữa dịch vụ đảm nhận — B sáng, L trưa, D tối. Nhà hàng: bất kỳ bữa nào; khách sạn: chỉ B ' +
        '(ăn sáng gồm trong giá phòng); loại khác bỏ qua. Cần dayNumber (dòng gắn ngày). Không gửi = giữ nguyên.',
      example: ['L'],
    }),
  alternatives: z
    .array(z.string().trim().min(1).max(200))
    .max(5, 'Tối đa 5 lựa chọn tương đương')
    .optional()
    .openapi({
      description:
        'Tên lựa chọn tương đương (vd khách sạn cùng hạng, cùng giá). Bản gửi khách in "X hoặc Y hoặc tương đương"; ' +
        'giá vẫn tính theo dòng chính. Gửi [] để xoá.',
      example: ['Novotel Hà Nội', 'Sheraton Hanoi West'],
    }),
  resource: ResourceInputSchema.optional(),
  dayNumber: z.number().int().positive().optional(),
  serviceCategory: z.enum(['ACCOMMODATION', 'TRANSPORT', 'DINING', 'ATTRACTION', 'VISA']).optional(),
  tourItemId: z.number().int().positive().nullish(),
  servicePriceId: z
    .number()
    .int()
    .positive()
    .nullish()
    .openapi({ description: 'Giá từ kho giá; dùng để điền giá nguồn/đơn vị' }),
  itemOrder: z.number().int().positive().optional().openapi({ description: 'Mặc định = lớn nhất + 1' }),
  name: z.string().trim().min(1).max(200).openapi({ example: 'Khách sạn đêm 1' }),
  description: z.string().nullish(),
  itemType: ItemTypeSchema.default('SERVICE'),
  priceSource: PriceSourceSchema.default('REPOSITORY'),
  quantity: z.number().positive().openapi({ example: 10 }),
  unit: z
    .string()
    .trim()
    .min(1)
    .max(50)
    .optional()
    .openapi({ description: 'Mặc định = pricingUnit của giá', example: 'ROOM' }),
  occurrenceCount: z.number().positive().default(1),
  supplierFocQuantity: qty()
    .optional()
    .openapi({ description: 'Gửi thì FOC thành MANUAL. Không gửi: theo ô giá / quy tắc FOC' }),
  costQuantity: qty().optional().openapi({ description: 'Mặc định = quantity − supplierFocQuantity' }),
  saleQuantity: qty().optional().openapi({ description: 'Mặc định = quantity' }),
  sourceUnitPrice: money().nullish().openapi({ description: 'Mặc định = netPrice của giá' }),
  sourceCurrencyCode: currencyCode().nullish(),
  conversionRate: z.number().positive().nullish().openapi({ description: 'Mặc định suy từ tỷ giá báo giá' }),
  baseCostUnitPrice: money()
    .optional()
    .openapi({ description: 'Giá vốn gốc (trước quy tắc). Mặc định = sourceUnitPrice × conversionRate' }),
  costUnitPrice: money()
    .optional()
    .openapi({ description: 'Không còn nhận (422): dùng baseCostUnitPrice', deprecated: true }),
  unitPrice: money()
    .optional()
    .openapi({ description: 'Giá bán/đv nhập tay → MANUAL. Không gửi: giá vốn sau quy tắc × (1 + markup)' }),
  salePriceMode: z.enum(['AUTO', 'MANUAL']).optional(),
  focMode: z.enum(['AUTO', 'MANUAL']).optional(),
  isApplied: z.boolean().default(true),
  singleRoomCount: z.number().int().min(0).max(1000).optional().openapi({
    description: 'Số phòng đơn của dòng lưu trú; phụ thu tự tính từ ô giá, cộng vào tổng (E1-06)',
  }),
  // Khớp NUMERIC(18,2): tối đa 2 chữ số thập phân, để DB lưu đúng số Sale nhập (không làm tròn ngầm).
  singleSupplementOverride: z
    .number()
    .min(0)
    .max(1_000_000_000_000)
    .refine((v) => Number(v.toFixed(2)) === v, 'Tối đa 2 chữ số thập phân')
    .nullish()
    .openapi({
      description:
        'Tổng phụ thu phòng đơn của dòng lưu trú do Sale nhập tay (tiền báo giá): thay số tự tính, không nhân ' +
        'phòng/đêm, không cộng markup. null = quay lại tự tính.',
    }),
});

export const CreateItemBodySchema = itemFields
  .extend({
    optionIds: z
      .array(z.number().int().positive())
      .default([])
      .openapi({ description: 'Nối dòng vào các phương án (bắt buộc nếu báo giá đã có phương án)' }),
  })
  .openapi('CreateQuotationItemBody');
export type CreateItemBody = z.output<typeof CreateItemBodySchema>;

export const UpdateItemBodySchema = itemFields
  .partial()
  .extend({
    itemType: ItemTypeSchema.optional(),
    priceSource: PriceSourceSchema.optional(),
    occurrenceCount: z.number().positive().optional(),
    supplierFocQuantity: qty().optional(),
    isApplied: z.boolean().optional(),
  })
  .openapi('UpdateQuotationItemBody');
export type UpdateItemBody = z.output<typeof UpdateItemBodySchema>;

export const ItemParamsSchema = z.object({
  id: z.coerce.number().int().positive(),
  itemId: z.coerce.number().int().positive(),
});
export const SaveQuotationDaySchema = z.object({
  dayNumber: z.number().int().positive(),
  title: z.string().trim().max(200),
  description: z.string().nullable(),
  /** Khu vực của ngày (UC-T04). Bỏ qua = giữ nguyên; null = xoá. */
  administrativeAreaId: z.number().int().positive().nullable().optional(),
  /** Số đêm nghỉ lại cuối ngày. Bỏ qua = giữ nguyên. */
  nights: z.number().int().min(0).max(60).optional(),
});
export const OptionParamsSchema = z.object({
  id: z.coerce.number().int().positive(),
  optionId: z.coerce.number().int().positive(),
});

export const QuotationOptionSchema = z
  .object({
    id: z.number().int(),
    quotationId: z.number().int(),
    code: z.string(),
    name: z.string(),
    isSelected: z.boolean(),
  })
  .openapi('QuotationOption');

export const CreateOptionBodySchema = z
  .object({
    code: z.string().trim().min(1).max(30).openapi({ example: 'A' }),
    name: z.string().trim().min(1).max(150).openapi({ example: 'Phương án khách sạn 4★' }),
    isSelected: z.boolean().default(false),
    itemIds: z
      .array(z.number().int().positive())
      .default([])
      .openapi({ description: 'Dòng thuộc phương án' }),
  })
  .openapi('CreateQuotationOptionBody');
export type CreateOptionBody = z.output<typeof CreateOptionBodySchema>;

export const SetOptionItemsBodySchema = z
  .object({ itemIds: z.array(z.number().int().positive()) })
  .openapi('SetQuotationOptionItemsBody');

export const PaxTierSchema = z
  .object({ minPayingGuests: z.number().int().positive(), maxPayingGuests: z.number().int().positive() })
  .refine(
    (t: { minPayingGuests: number; maxPayingGuests: number }) => t.maxPayingGuests >= t.minPayingGuests,
    { message: 'max phải >= min' },
  )
  .openapi('QuotationPaxTier');

export const SetPaxTiersBodySchema = z
  .object({
    tiers: z.array(PaxTierSchema).openapi({ example: [{ minPayingGuests: 10, maxPayingGuests: 14 }] }),
  })
  .refine(
    (b: { tiers: { minPayingGuests: number; maxPayingGuests: number }[] }) => {
      const sorted = [...b.tiers].sort((a, c) => a.minPayingGuests - c.minPayingGuests);
      return sorted.every((t, i) => i === 0 || t.minPayingGuests > sorted[i - 1]!.maxPayingGuests);
    },
    { message: 'Các bậc số khách không được chồng nhau', path: ['tiers'] },
  )
  .openapi('SetQuotationPaxTiersBody');

export const QuotationTermSchema = z
  .object({
    termType: z.string().trim().min(1).max(30).openapi({ example: 'INCLUSION' }),
    content: z.string().trim().min(1),
    languageCode: z.string().trim().min(2).max(10).default('en'),
  })
  .openapi('QuotationTerm');

export const SetTermsBodySchema = z
  .object({ terms: z.array(QuotationTermSchema) })
  .openapi('SetQuotationTermsBody');
