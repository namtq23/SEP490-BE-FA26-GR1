import { z } from '../../docs/zod.js';

export const EquivalentTierSchema = z
  .enum(['STANDARD', 'INTERNATIONAL', 'LOCAL', 'NEAR_THRESHOLD'])
  .openapi('EquivalentTier');

export const RoomTypeSchema = z
  .object({
    id: z.number().int(),
    hotelId: z.number().int(),
    name: z.string(),
    maxOccupancy: z.number().int(),
    bedType: z.string().nullable(),
    isRoh: z.boolean().openapi({ description: 'Run-of-house' }),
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
