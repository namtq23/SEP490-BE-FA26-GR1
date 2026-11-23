import {
  currencyCode,
  isoDate,
  money,
  queryBoolean,
  ServiceCategorySchema,
} from '../../docs/common.schemas.js';
import { z } from '../../docs/zod.js';
import { PaginationQuerySchema, paginatedSchema } from '../../shared/http/pagination.js';

const date = () => z.string().openapi({ format: 'date', example: '2026-12-01' });
const id = () => z.number().int().positive();
const datesInOrder = (v: { validFrom?: string; validTo?: string }) =>
  !v.validFrom || !v.validTo || v.validFrom <= v.validTo;
const datesMessage = { message: 'validFrom phải <= validTo', path: ['validTo'] };

// ---------------- Giá dịch vụ ----------------
const SERVICE_REFS = [
  'roomTypeId',
  'vehicleRouteId',
  'visaServiceId',
  'menuPackageId',
  'ticketTypeId',
] as const;

export const ServicePriceSchema = z
  .object({
    id: z.number().int(),
    priceContractId: z.number().int().nullable().openapi({ description: 'NULL = giá công bố' }),
    contractAddendumId: z.number().int().nullable(),
    seasonId: z.number().int().nullable(),
    marketSegmentId: z.number().int().nullable().openapi({ description: 'NULL = mọi phân khúc' }),
    roomTypeId: z.number().int().nullable(),
    vehicleRouteId: z.number().int().nullable(),
    vehicleTypeId: z.number().int().nullable(),
    visaServiceId: z.number().int().nullable(),
    menuPackageId: z.number().int().nullable(),
    ticketTypeId: z.number().int().nullable(),
    updatedBy: z.number().int(),
    unitPrice: z.number(),
    offerPrice: z.number().nullable(),
    netPrice: z
      .number()
      .nullable()
      .openapi({ description: 'Cột sinh tự động = COALESCE(offerPrice, unitPrice)' }),
    currencyCode: z.string(),
    pricingUnit: z.string(),
    singleSupplement: z.number().nullable(),
    focPaidQuantity: z.number().int().nullable(),
    focFreeQuantity: z.number().int().nullable(),
    extraKmPrice: z.number().nullable(),
    validFrom: date(),
    validTo: date(),
    conditions: z.string().nullable(),
    isActive: z.boolean(),
    updatedAt: z.string().openapi({ format: 'date-time' }),
  })
  .openapi('ServicePrice');
export const ServicePricePageSchema = paginatedSchema(ServicePriceSchema, 'ServicePricePage');

const priceFields = z.object({
  priceContractId: id().nullish(),
  contractAddendumId: id().nullish(),
  seasonId: id().nullish(),
  marketSegmentId: id().nullish(),
  roomTypeId: id().nullish(),
  vehicleRouteId: id().nullish(),
  vehicleTypeId: id().nullish(),
  visaServiceId: id().nullish(),
  menuPackageId: id().nullish(),
  ticketTypeId: id().nullish(),
  unitPrice: money().openapi({ description: 'Giá chung theo biểu giá NCC', example: 100 }),
  offerPrice: money().nullish().openapi({ description: 'Giá riêng cho BBK (nếu có)', example: 90 }),
  currencyCode: currencyCode(),
  pricingUnit: z.string().trim().min(1).max(50).openapi({ example: 'ROOM' }),
  singleSupplement: money().nullish(),
  focPaidQuantity: z.number().int().positive().nullish().openapi({ description: 'FOC "15+1" → 15' }),
  focFreeQuantity: z.number().int().positive().nullish().openapi({ description: 'FOC "15+1" → 1' }),
  extraKmPrice: money().nullish(),
  validFrom: isoDate(),
  validTo: isoDate(),
  conditions: z.string().nullish(),
  isActive: z.boolean().default(true),
});

export const CreateServicePriceBodySchema = priceFields
  .refine((v: z.output<typeof priceFields>) => SERVICE_REFS.filter((k) => v[k] != null).length === 1, {
    message: `Phải chọn đúng một dịch vụ: ${SERVICE_REFS.join(' | ')}`,
    path: ['roomTypeId'],
  })
  .refine(datesInOrder, datesMessage)
  .openapi('CreateServicePriceBody');
export type CreateServicePriceBody = z.output<typeof CreateServicePriceBodySchema>;

// Dịch vụ của dòng giá không đổi được; muốn đổi → tắt giá cũ, tạo giá mới.
export const UpdateServicePriceBodySchema = priceFields
  .omit({
    roomTypeId: true,
    vehicleRouteId: true,
    visaServiceId: true,
    menuPackageId: true,
    ticketTypeId: true,
  })
  .partial()
  .extend({ isActive: z.boolean().optional() })
  .refine(datesInOrder, datesMessage)
  .openapi('UpdateServicePriceBody');
export type UpdateServicePriceBody = z.output<typeof UpdateServicePriceBodySchema>;

export const ServicePriceListQuerySchema = PaginationQuerySchema.extend({
  priceContractId: z.coerce.number().int().positive().optional(),
  roomTypeId: z.coerce.number().int().positive().optional(),
  isActive: queryBoolean().optional(),
});
export type ServicePriceListQuery = z.output<typeof ServicePriceListQuerySchema>;

// ---------------- Kho giá (v_price_repository) ----------------
export const PriceRepositoryQuerySchema = PaginationQuerySchema.extend({
  countryId: z.coerce.number().int().positive().optional(),
  search: z.string().trim().max(200).optional(),
  serviceCategory: ServiceCategorySchema.optional(),
  supplierId: z.coerce.number().int().positive().optional(),
  marketSegmentId: z.coerce
    .number()
    .int()
    .positive()
    .optional()
    .openapi({ description: 'Giá của phân khúc này + giá áp mọi phân khúc (NULL)' }),
  date: isoDate().optional().openapi({ description: 'Chỉ giá còn hiệu lực vào ngày sử dụng này' }),
  roomTypeId: z.coerce.number().int().positive().optional(),
  starTierIds: z
    .string()
    .regex(/^\d+(,\d+)*$/, 'starTierIds dạng 1,2,3')
    .transform((v) => [...new Set(v.split(',').map(Number))])
    .optional()
    .openapi({ description: 'Lọc theo hạng sao KS; chỉ giá phòng khớp hạng', example: '1,2' }),
});
export type PriceRepositoryQuery = z.output<typeof PriceRepositoryQuerySchema>;

export const PriceRepositoryRowSchema = ServicePriceSchema.extend({
  countryId: z.number().int().nullable(),
  vehicleRegionId: z
    .number()
    .int()
    .nullable()
    .openapi({ description: 'Vùng miền NCC (chỉ dịch vụ vận chuyển)' }),
  contractNumber: z.string().nullable(),
  contractValidTo: date().nullable(),
  supplierId: z.number().int(),
  supplierName: z.string(),
  serviceCategory: ServiceCategorySchema,
  serviceName: z.string().nullable().openapi({ example: 'Biển Xanh Resort – Deluxe Twin' }),
  starTierId: z.number().int().nullable().openapi({ description: 'Hạng sao của KS (chỉ dòng lưu trú)' }),
}).openapi('PriceRepositoryRow');
// ---------------- Giá theo NCC (kèm lịch sử: giá đã ngừng dùng) ----------------
export const SupplierPriceQuerySchema = z.object({ supplierId: z.coerce.number().int().positive() });
export const SupplierPriceRowSchema = ServicePriceSchema.extend({
  serviceCategory: ServiceCategorySchema,
  serviceName: z.string().nullable().openapi({ example: 'Biển Xanh Resort – Deluxe Twin' }),
  contractNumber: z.string().nullable(),
  seasonName: z.string().nullable(),
}).openapi('SupplierPriceRow');
export const SupplierPricesSchema = z.array(SupplierPriceRowSchema).openapi('SupplierPrices');

export const PriceRepositoryPageSchema = paginatedSchema(PriceRepositoryRowSchema, 'PriceRepositoryPage');
