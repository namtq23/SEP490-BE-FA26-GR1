import { z } from '../../docs/zod.js';
import { PaginationQuerySchema, paginatedSchema } from '../../shared/http/pagination.js';

export const EquivalentTierSchema = z
  .enum(['STANDARD', 'INTERNATIONAL', 'LOCAL', 'NEAR_THRESHOLD'])
  .openapi('EquivalentTier');

export const RoomTypeSchema = z
  .object({
    id: z.number().int(),
    hotelId: z.number().int(),
    name: z.string(),
    nameEn: z.string().nullable().openapi({ description: 'Tên tiếng Anh (cho bản in song ngữ)' }),
    nameZh: z.string().nullable().openapi({ description: 'Tên tiếng Trung (cho bản in song ngữ)' }),
    maxOccupancy: z.number().int(),
    bedType: z.string().nullable(),
    isRoh: z.boolean().openapi({ description: 'Run-of-house' }),
    isActive: z.boolean().optional(),
  })
  .openapi('RoomType');

export const HotelSchema = z
  .object({
    id: z.number().int(),
    supplierId: z.number().int(),
    name: z.string(),
    address: z.string().nullable(),
    starRating: z.number().int().nullable(),
    equivalentTier: EquivalentTierSchema.nullable(),
  })
  .openapi('Hotel');

export const HotelDetailSchema = HotelSchema.extend({ roomTypes: z.array(RoomTypeSchema) }).openapi(
  'HotelDetail',
);

const SupplierStatusSchema = z.enum(['ACTIVE', 'INACTIVE']);

// ---- BE-ACC-08: tra cứu khách sạn toàn hệ thống ----
export const HotelListQuerySchema = PaginationQuerySchema.extend({
  supplierId: z.coerce.number().int().positive().optional(),
  search: z
    .string()
    .trim()
    .min(1)
    .optional()
    .openapi({ description: 'Tìm theo tên hoặc địa chỉ (không phân biệt hoa thường)' }),
  starRating: z.coerce.number().int().min(1).max(5).optional(),
  equivalentTier: EquivalentTierSchema.optional(),
  supplierStatus: SupplierStatusSchema.optional().openapi({ description: 'Mặc định trả mọi trạng thái NCC' }),
});
export type HotelListQuery = z.output<typeof HotelListQuerySchema>;

export const HotelListItemSchema = HotelSchema.extend({
  supplierCode: z.string(),
  supplierName: z.string(),
  supplierStatus: SupplierStatusSchema,
  roomTypeCount: z.number().int(),
}).openapi('HotelListItem');
export const HotelPageSchema = paginatedSchema(HotelListItemSchema, 'HotelPage');

// ---- BE-ACC-09: chi tiết hạng phòng ----
export const RoomTypeDetailSchema = RoomTypeSchema.extend({
  hotel: z.object({ id: z.number().int(), name: z.string(), starRating: z.number().int().nullable() }),
  supplier: z.object({
    id: z.number().int(),
    code: z.string(),
    name: z.string(),
    status: SupplierStatusSchema,
  }),
}).openapi('RoomTypeDetail');

export const CreateHotelBodySchema = z
  .object({
    name: z.string().trim().min(1).max(255).openapi({ example: 'Biển Xanh Resort Đà Nẵng' }),
    address: z.string().trim().max(255).nullish(),
    starRating: z.number().int().min(1).max(5).nullish().openapi({ example: 4 }),
    equivalentTier: EquivalentTierSchema.nullish(),
  })
  .openapi('CreateHotelBody');
export type CreateHotelBody = z.output<typeof CreateHotelBodySchema>;
export const UpdateHotelBodySchema = CreateHotelBodySchema.partial().openapi('UpdateHotelBody');
export type UpdateHotelBody = z.output<typeof UpdateHotelBodySchema>;

export const CreateRoomTypeBodySchema = z
  .object({
    name: z.string().trim().min(1).max(100).openapi({ example: 'Deluxe Twin' }),
    nameEn: z.string().trim().max(100).nullish().openapi({ example: 'Deluxe Twin' }),
    nameZh: z.string().trim().max(100).nullish().openapi({ example: '豪华双床房' }),
    maxOccupancy: z.number().int().positive().openapi({ example: 2 }),
    bedType: z.string().trim().max(100).nullish().openapi({ example: 'Twin' }),
    isRoh: z.boolean().default(false),
  })
  .openapi('CreateRoomTypeBody');
export type CreateRoomTypeBody = z.output<typeof CreateRoomTypeBodySchema>;
export const UpdateRoomTypeBodySchema = CreateRoomTypeBodySchema.partial()
  .extend({ isRoh: z.boolean().optional() })
  .openapi('UpdateRoomTypeBody');
export type UpdateRoomTypeBody = z.output<typeof UpdateRoomTypeBodySchema>;
