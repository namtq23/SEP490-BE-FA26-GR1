import { z } from '../../docs/zod.js';
export const ResourceInputSchema = z.strictObject({
  category: z.enum(['ACCOMMODATION', 'DINING', 'ATTRACTION', 'TRANSPORT', 'VISA']),
  id: z.number().int().positive(),
  vehicleTypeId: z.number().int().positive().optional(),
});
export const ResourcesQuerySchema = z.object({ supplierId: z.coerce.number().int().positive() });
export const ResourcesSchema = z.object({
  supplier: z.object({ id: z.number(), name: z.string(), serviceCategory: z.string() }),
  resources: z.array(
    z.object({
      id: z.number(),
      name: z.string(),
      /** Chỉ có với NCC nhà hàng: thông tin suất ăn hiển thị khi chọn dịch vụ. */
      menu: z
        .object({
          mealType: z.string().nullable(),
          minimumGuests: z.number().nullable(),
          content: z.string().nullable(),
        })
        .optional(),
    }),
  ),
  vehicleTypes: z.array(z.object({ id: z.number(), name: z.string(), seatCapacity: z.number() })),
});
