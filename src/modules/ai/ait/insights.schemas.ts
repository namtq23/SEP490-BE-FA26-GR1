import { z } from 'zod';
export const InsightQuerySchema = z
  .object({
    marketSegmentId: z.coerce.number().int().positive().optional(),
    targetType: z.enum(['TOUR', 'HOTEL', 'RESTAURANT', 'ATTRACTION', 'VEHICLE_ROUTE']).optional(),
    targetId: z.coerce.number().int().positive().optional(),
    tourId: z.coerce.number().int().positive().optional(),
    areaId: z.coerce.number().int().positive().optional(),
    aspect: z.string().optional(),
    minConfidence: z.enum(['WEAK', 'MODERATE', 'STRONG']).default('MODERATE'),
    limit: z.coerce.number().int().min(1).max(200).default(50),
  })
  .refine((q) => q.marketSegmentId || q.tourId || q.areaId || (q.targetType && q.targetId), {
    message: 'Cần thị trường, lịch trình, khu vực hoặc thực thể',
  });
export const InsightResultSchema = z.object({
  computedAt: z.unknown(),
  items: z.array(z.record(z.string(), z.unknown())),
});
export const TourMarketsSchema = z.object({
  tourId: z.number(),
  rootTourId: z.number(),
  markets: z.array(z.record(z.string(), z.unknown())),
});
