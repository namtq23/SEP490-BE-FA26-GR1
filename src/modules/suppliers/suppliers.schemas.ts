import { ServiceCategorySchema } from '../../docs/common.schemas.js';
import { ContractSchema, ContractStatusSchema } from '../prices/contracts.schemas.js';
import { z } from '../../docs/zod.js';
import { PaginationQuerySchema, paginatedSchema } from '../../shared/http/pagination.js';

export const SupplierStatusSchema = z.enum(['ACTIVE', 'INACTIVE']).openapi('SupplierStatus');

export const SupplierSchema = z
  .object({
    id: z.number().int(),
    code: z.string(),
    name: z.string(),
    chineseName: z.string().nullable(),
    serviceCategory: ServiceCategorySchema,
    taxCode: z.string().nullable(),
    address: z.string().nullable(),
    status: SupplierStatusSchema,
    countryId: z
      .number()
      .int()
      .nullable()
      .openapi({ description: 'Khu vực (quốc gia); NCC cũ có thể chưa có' }),
    countryCode: z.string().nullable().optional().openapi({ example: 'VN' }),
    countryName: z.string().nullable().optional().openapi({ example: 'Việt Nam' }),
    vehicleRegionId: z
      .number()
      .int()
      .nullable()
      .optional()
      .openapi({ description: 'Vùng miền (NCC vận chuyển); có thể chưa chọn' }),
    vehicleRegionName: z.string().nullable().optional().openapi({ example: 'Miền Bắc' }),
    administrativeAreaId: z.number().int().nullable().optional().openapi({
      description: 'Tỉnh/thành (0018) — để lọc NCC theo khu vực khi ghép tour; có thể chưa chọn',
    }),
    administrativeAreaName: z.string().nullable().optional().openapi({ example: 'Huế' }),
  })
  .openapi('Supplier');

export const SupplierContactSchema = z
  .object({
    id: z.number().int(),
    supplierId: z.number().int(),
    name: z.string(),
    position: z.string().nullable(),
    phone: z.string().nullable(),
    email: z.string().nullable(),
    zaloWechat: z.string().nullable(),
    isPrimary: z.boolean(),
  })
  .openapi('SupplierContact');

export const SupplierDetailSchema = SupplierSchema.extend({
  contacts: z.array(SupplierContactSchema),
}).openapi('SupplierDetail');

export const SupplierListQuerySchema = PaginationQuerySchema.extend({
  serviceCategory: ServiceCategorySchema.optional(),
  status: SupplierStatusSchema.optional(),
  countryId: z.coerce.number().int().positive().optional().openapi({ description: 'Lọc theo khu vực' }),
  areaId: z.coerce
    .number()
    .int()
    .positive()
    .optional()
    .openapi({ description: 'Lọc theo tỉnh/thành (administrativeAreaId)' }),
  search: z.string().trim().min(1).optional().openapi({ description: 'Tìm theo mã, tên, tên tiếng Trung' }),
});
export type SupplierListQuery = z.output<typeof SupplierListQuerySchema>;

export const CodeAvailabilityQuerySchema = z.object({
  code: z.string().trim().min(1).max(50).openapi({ example: 'NCC-KS-001' }),
  excludeId: z.coerce.number().int().positive().optional().openapi({ description: 'Bỏ qua NCC đang sửa' }),
});
export const CodeAvailabilitySchema = z
  .object({ available: z.boolean() })
  .openapi('SupplierCodeAvailability');
export const SupplierScaleSchema = z
  .object({
    starRating: z.number().int().nullable(),
    starTierName: z.string().nullable().openapi({ example: '5★ quốc tế' }),
    seatCapacities: z.array(z.number().int()).openapi({ example: [16, 29, 45] }),
    mealPrice: z
      .object({ min: z.number(), max: z.number(), currencyCode: z.string() })
      .nullable()
      .openapi({ description: 'Khoảng giá suất NET theo tiền tệ có nhiều dòng giá nhất' }),
    ticketTypes: z.array(z.string()),
    visaTypes: z.array(z.string()),
  })
  .openapi('SupplierScale', {
    description:
      'Cột "Hạng / quy mô": KS = hạng sao; xe = số chỗ có giá; nhà hàng = khoảng giá suất; cảnh điểm = loại vé; visa = loại visa',
  });

export const SupplierListItemSchema = SupplierSchema.extend({
  scale: SupplierScaleSchema.optional(),
  contracts: z
    .array(
      ContractSchema.extend({
        status: ContractStatusSchema,
        daysToExpiry: z.number().int().openapi({ description: 'validTo − hôm nay (âm khi đã hết hạn)' }),
      }),
    )
    .openapi({ description: 'HĐ giá của NCC (hết hạn muộn nhất trước) — FE chọn HĐ hiện hành' }),
  lastActivityAt: z.string().nullable().openapi({
    format: 'date-time',
    description: 'Lần sửa gần nhất của NCC, HĐ của NCC (audit_log) hoặc bảng giá; null nếu chưa có',
  }),
}).openapi('SupplierListItem');

export const SupplierPageSchema = paginatedSchema(SupplierListItemSchema, 'SupplierPage');

const text = (max: number) => z.string().trim().max(max).nullish();

export const ContactParamsSchema = z.object({
  id: z.coerce.number().int().positive(),
  contactId: z.coerce.number().int().positive(),
});

export const CreateContactBodySchema = z
  .object({
    name: z.string().trim().min(1).max(100).openapi({ example: 'Chị Hoa' }),
    position: text(100),
    phone: text(30),
    email: z.email().max(255).nullish(),
    zaloWechat: text(100),
    isPrimary: z.boolean().default(false),
  })
  .openapi('CreateSupplierContactBody');
export type CreateContactBody = z.output<typeof CreateContactBodySchema>;

export const ReplaceContactsBodySchema = z
  .object({
    contacts: z
      .array(
        CreateContactBodySchema.extend({
          id: z.number().int().positive().optional().openapi({ description: 'Có id = sửa; không id = thêm' }),
        }),
      )
      .max(50),
  })
  .openapi('ReplaceSupplierContactsBody');
export type ReplaceContactsBody = z.output<typeof ReplaceContactsBodySchema>;

const SupplierFieldsSchema = z.object({
  code: z.string().trim().min(1).max(50).openapi({ example: 'NCC-KS-001' }),
  name: z.string().trim().min(1).max(255).openapi({ example: 'Khách sạn Biển Xanh' }),
  chineseName: text(255),
  serviceCategory: ServiceCategorySchema,
  taxCode: text(50),
  address: text(255),
  countryId: z
    .number({ error: 'Chọn khu vực' })
    .int()
    .positive()
    .openapi({ description: 'Khu vực (quốc gia) — GET /catalog/countries' }),
  vehicleRegionId: z
    .number()
    .int()
    .positive()
    .nullish()
    .openapi({ description: 'Vùng miền cho NCC vận chuyển — GET /catalog/vehicle-regions' }),
  administrativeAreaId: z.number().int().positive().nullish().openapi({
    description: 'Tỉnh/thành thuộc countryId — GET /catalog/administrative-areas?countryId=…; null = bỏ chọn',
  }),
});

export const CreateSupplierBodySchema = SupplierFieldsSchema.extend({
  contacts: z
    .array(CreateContactBodySchema)
    .max(50)
    .optional()
    .openapi({ description: 'Liên hệ tạo cùng NCC trong một transaction; tối đa 1 liên hệ chính' }),
}).openapi('CreateSupplierBody');
export type CreateSupplierBody = z.output<typeof CreateSupplierBodySchema>;

// Loại dịch vụ không đổi được sau khi tạo (dịch vụ con đã gắn theo loại). Liên hệ sửa qua /contacts.
export const UpdateSupplierBodySchema = SupplierFieldsSchema.omit({ serviceCategory: true })
  .partial()
  .openapi('UpdateSupplierBody');
export type UpdateSupplierBody = z.output<typeof UpdateSupplierBodySchema>;

export const UpdateContactBodySchema = CreateContactBodySchema.partial()
  .extend({ isPrimary: z.boolean().optional() })
  .openapi('UpdateSupplierContactBody');
export type UpdateContactBody = z.output<typeof UpdateContactBodySchema>;
