import { z } from '../../docs/zod.js';
import { PaginationQuerySchema, paginatedSchema } from '../../shared/http/pagination.js';

const SupplierStatusSchema = z.enum(['ACTIVE', 'INACTIVE']);

export const VehicleRouteSchema = z
  .object({
    id: z.number().int(),
    supplierId: z.number().int(),
    name: z.string(),
    origin: z.string(),
    destination: z.string(),
    distanceKm: z.number().nullable(),
    standardHours: z.number().nullable(),
    isActive: z.boolean().optional(),
  })
  .openapi('VehicleRoute');

// ---- BE-TRN-03: tra cứu tuyến toàn hệ thống ----
export const VehicleRouteListQuerySchema = PaginationQuerySchema.extend({
  supplierId: z.coerce.number().int().positive().optional(),
  search: z
    .string()
    .trim()
    .min(1)
    .optional()
    .openapi({ description: 'Tìm theo tên tuyến, điểm đi, điểm đến (không phân biệt hoa thường)' }),
  supplierStatus: SupplierStatusSchema.optional(),
});
export type VehicleRouteListQuery = z.output<typeof VehicleRouteListQuerySchema>;

export const VehicleRouteListItemSchema = VehicleRouteSchema.extend({
  supplierCode: z.string(),
  supplierName: z.string(),
  supplierStatus: SupplierStatusSchema,
}).openapi('VehicleRouteListItem');
export const VehicleRoutePageSchema = paginatedSchema(VehicleRouteListItemSchema, 'VehicleRoutePage');

// ---- BE-TRN-04: chi tiết tuyến ----
export const VehicleRouteDetailSchema = VehicleRouteSchema.extend({
  supplier: z.object({
    id: z.number().int(),
    code: z.string(),
    name: z.string(),
    status: SupplierStatusSchema,
  }),
  pricedVehicleTypes: z.array(
    z.object({
      id: z.number().int(),
      name: z.string(),
      seatCapacity: z.number().int().nullable(),
      activePriceCount: z.number().int(),
    }),
  ),
  usage: z.object({
    servicePriceCount: z.number().int(),
    tourItemCount: z.number().int(),
    tourGroupServiceCount: z.number().int().openapi({ description: 'Dịch vụ đoàn (DB 57 bảng)' }),
  }),
}).openapi('VehicleRouteDetail');
export type VehicleRouteDetail = z.output<typeof VehicleRouteDetailSchema>;

// ---- Loại xe (Vehicle Types) ----
export const VehicleTypeSchema = z
  .object({
    id: z.number().int(),
    name: z.string(),
    seatCapacity: z.number().int(),
  })
  .openapi('VehicleType');
export type VehicleType = z.output<typeof VehicleTypeSchema>;

export const CreateVehicleTypeBodySchema = z
  .object({
    name: z.string().trim().min(1).max(100).openapi({ example: 'Xe 29 chỗ Thaco' }),
    seatCapacity: z.number().int().min(1).max(100).openapi({ example: 29 }),
  })
  .openapi('CreateVehicleTypeBody');
export type CreateVehicleTypeBody = z.output<typeof CreateVehicleTypeBodySchema>;

export const UpdateVehicleTypeBodySchema = CreateVehicleTypeBodySchema.partial().openapi('UpdateVehicleTypeBody');
export type UpdateVehicleTypeBody = z.output<typeof UpdateVehicleTypeBodySchema>;

// ---- Tạo / sửa ----
const routeFields = z.object({
  name: z.string().trim().min(1).max(200).openapi({ example: 'Đà Nẵng – Hội An' }),
  origin: z.string().trim().min(1).max(255).openapi({ example: 'Đà Nẵng' }),
  destination: z.string().trim().min(1).max(255).openapi({ example: 'Hội An' }),
  distanceKm: z.number().min(0).multipleOf(0.01).nullish().openapi({ example: 30 }),
  standardHours: z.number().positive().multipleOf(0.1).nullish().openapi({ example: 1 }),
});
export const CreateVehicleRouteBodySchema = routeFields.openapi('CreateVehicleRouteBody');
export type CreateVehicleRouteBody = z.output<typeof CreateVehicleRouteBodySchema>;
export const UpdateVehicleRouteBodySchema = routeFields.partial().openapi('UpdateVehicleRouteBody');
export type UpdateVehicleRouteBody = z.output<typeof UpdateVehicleRouteBodySchema>;
