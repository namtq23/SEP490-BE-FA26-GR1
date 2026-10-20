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

// ---------------- Hợp đồng giá ----------------
export const ContractSchema = z
  .object({
    id: z.number().int(),
    supplierId: z.number().int(),
    recordedBy: z.number().int(),
    contractNumber: z.string(),
    validFrom: date(),
    validTo: date(),
    documentUrl: z.string().nullable(),
  })
  .openapi('PriceContract');
export const ContractPageSchema = paginatedSchema(ContractSchema, 'PriceContractPage');

export const ContractListQuerySchema = PaginationQuerySchema.extend({
  supplierId: z.coerce.number().int().positive().optional(),
  activeOn: isoDate().optional().openapi({ description: 'Chỉ HĐ còn hiệu lực vào ngày này' }),
  search: z.string().trim().min(1).optional().openapi({ description: 'Tìm theo số HĐ' }),
});
export type ContractListQuery = z.output<typeof ContractListQuerySchema>;

const contractFields = z.object({
  supplierId: id(),
  contractNumber: z.string().trim().min(1).max(100).openapi({ example: 'HĐ-2026/KS-001' }),
  validFrom: isoDate(),
  validTo: isoDate(),
  documentUrl: z.url().nullish(),
});
export const CreateContractBodySchema = contractFields
  .refine(datesInOrder, datesMessage)
  .openapi('CreateContractBody');
export type CreateContractBody = z.output<typeof CreateContractBodySchema>;
export const UpdateContractBodySchema = contractFields
  .omit({ supplierId: true })
  .partial()
  .refine(datesInOrder, datesMessage)
  .openapi('UpdateContractBody');
export type UpdateContractBody = z.output<typeof UpdateContractBodySchema>;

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
});
export type PriceRepositoryQuery = z.output<typeof PriceRepositoryQuerySchema>;

export const PriceRepositoryRowSchema = ServicePriceSchema.extend({
  supplierId: z.number().int(),
  supplierName: z.string(),
  serviceCategory: ServiceCategorySchema,
  serviceName: z.string().nullable().openapi({ example: 'Biển Xanh Resort – Deluxe Twin' }),
}).openapi('PriceRepositoryRow');
export const PriceRepositoryPageSchema = paginatedSchema(PriceRepositoryRowSchema, 'PriceRepositoryPage');
