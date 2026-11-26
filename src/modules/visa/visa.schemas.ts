import { z } from '../../docs/zod.js';
import { PaginationQuerySchema, paginatedSchema } from '../../shared/http/pagination.js';

export const SERVICE_TIERS = ['STANDARD', 'FAST_TRACK', 'VIP'] as const;
const SupplierStatusSchema = z.enum(['ACTIVE', 'INACTIVE']);

export const VisaTypeSchema = z
  .object({ id: z.number().int(), code: z.string(), name: z.string(), description: z.string().nullable() })
  .openapi('VisaType');

export const VisaServiceSchema = z
  .object({
    id: z.number().int(),
    supplierId: z.number().int(),
    visaTypeId: z.number().int(),
    visaTypeCode: z.string(),
    visaTypeName: z.string(),
    name: z.string(),
    country: z.string().nullable(),
    countryId: z.number().int().nullable(),
    countryName: z.string().nullable(),
    serviceLevel: z.string().nullable(),
    serviceLocation: z.string().nullable(),
    processingDays: z.number().int().nullable(),
    airportCode: z.string().nullable().openapi({ example: 'SGN' }),
    serviceTier: z.enum(SERVICE_TIERS).nullable(),
    processNotes: z.string().nullable(),
    isActive: z.boolean().optional(),
  })
  .openapi('VisaService');

// ---- BE-VIS-03 ----
export const VisaServiceListQuerySchema = PaginationQuerySchema.extend({
  supplierId: z.coerce.number().int().positive().optional(),
  visaTypeId: z.coerce.number().int().positive().optional(),
  country: z.string().trim().min(1).optional().openapi({ description: 'Không phân biệt hoa thường' }),
  countryId: z.coerce.number().int().positive().optional(),
  airportCode: z.string().trim().min(1).max(10).optional().openapi({ description: 'Không phân biệt hoa thường' }),
  serviceTier: z.enum(SERVICE_TIERS).optional(),
  search: z.string().trim().min(1).optional().openapi({ description: 'Tên dịch vụ' }),
  supplierStatus: SupplierStatusSchema.optional(),
});
export type VisaServiceListQuery = z.output<typeof VisaServiceListQuerySchema>;
export const VisaServicePageSchema = paginatedSchema(
  VisaServiceSchema.extend({
    supplierCode: z.string(),
    supplierName: z.string(),
    supplierStatus: SupplierStatusSchema,
  }).openapi('VisaServiceListItem'),
  'VisaServicePage',
);

// ---- BE-VIS-04 ----
export const RECORD_STATUSES = ['DRAFT', 'SUBMITTED', 'APPROVED', 'REJECTED', 'CANCELLED'] as const;
export const VisaServiceDetailSchema = VisaServiceSchema.extend({
  supplier: z.object({
    id: z.number().int(),
    code: z.string(),
    name: z.string(),
    status: SupplierStatusSchema,
  }),
  activePriceCount: z.number().int().openapi({ description: 'Giá is_active còn hiệu lực hôm nay' }),
  recordCounts: z.object(
    Object.fromEntries(RECORD_STATUSES.map((s) => [s, z.number().int()])) as Record<
      (typeof RECORD_STATUSES)[number],
      z.ZodNumber
    >,
  ),
}).openapi('VisaServiceDetail');

// ---- Ghi ----
const text = (max: number) => z.string().trim().max(max).nullish();
const serviceFields = z.object({
  visaTypeId: z.number().int().positive(),
  name: z.string().trim().min(1).max(200).openapi({ example: 'E-visa Việt Nam 30 ngày' }),
  country: text(100),
  countryId: z.number().int().positive().nullish(),
  airportCode: z.string().trim().min(1).max(10).nullish().openapi({ example: 'SGN' }),
  serviceTier: z.enum(SERVICE_TIERS).nullish(),
  processNotes: text(5000),
  serviceLevel: text(50),
  serviceLocation: text(200),
  processingDays: z.number().int().min(0).nullish(),
});
export const CreateVisaServiceBodySchema = serviceFields.openapi('CreateVisaServiceBody');
export type CreateVisaServiceBody = z.output<typeof CreateVisaServiceBodySchema>;
// strict: không đổi NCC (gửi supplierId → 400).
export const UpdateVisaServiceBodySchema = serviceFields.partial().strict().openapi('UpdateVisaServiceBody');
export type UpdateVisaServiceBody = z.output<typeof UpdateVisaServiceBodySchema>;
