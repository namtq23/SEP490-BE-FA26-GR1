import { z } from '../../docs/zod.js';
import { PaginationQuerySchema, paginatedSchema } from '../../shared/http/pagination.js';
import { ResourceInputSchema } from './tour-resources.schemas.js';

export const category = z.enum(['ACCOMMODATION', 'TRANSPORT', 'VISA', 'DINING', 'ATTRACTION']);
const title = z.string().trim().max(200);
export const ItemInputSchema = z.strictObject({
  id: z.number().int().positive().optional(),
  description: z.string().trim().min(1).max(4000),
  serviceCategory: category.nullable(),
  quantity: z.number().positive().max(9999999999.99).nullable(),
  unit: z.string().trim().max(50).nullable(),
  resource: ResourceInputSchema.optional(),
});
export const DayInputSchema = z.strictObject({
  title,
  description: z.string().trim().max(20000).nullable(),
  items: z
    .array(ItemInputSchema)
    .max(100)
    .refine(
      (rows) =>
        new Set(rows.flatMap((r) => (r.id === undefined ? [] : [r.id]))).size ===
        rows.filter((r) => r.id !== undefined).length,
      'Một dịch vụ không thể xuất hiện hai lần.',
    ),
});
export const CreateTourSchema = z
  .strictObject({
    name: z.string().trim().min(1).max(255),
    durationDays: z.number().int().min(1).max(60),
    dayTitles: z.array(title).min(1).max(60),
  })
  .refine((v) => v.dayTitles.length === v.durationDays, 'Cần đủ tiêu đề cho từng ngày.');
export const DuplicateTourSchema = z.strictObject({
  name: z.string().trim().min(1).max(255).optional(),
});
export const UpdateTourSchema = z.strictObject({
  name: z.string().trim().min(1).max(255),
  durationDays: z.number().int().min(1).max(60),
});
export const TourQuerySchema = PaginationQuerySchema.extend({
  search: z.string().trim().max(255).optional(),
  durationDays: z.coerce.number().int().min(1).max(60).optional(),
});
export const DayParamSchema = z.object({
  id: z.coerce.number().int().positive(),
  dayNumber: z.coerce.number().int().min(1).max(60),
});
export const ItemSchema = ItemInputSchema.extend({
  id: z.number().int(),
  itemOrder: z.number().int(),
  roomTypeId: z.number().nullable(),
  vehicleRouteId: z.number().nullable(),
  vehicleTypeId: z.number().nullable(),
  visaServiceId: z.number().nullable(),
  menuPackageId: z.number().nullable(),
  ticketTypeId: z.number().nullable(),
  servicePriceId: z.number().nullable(),
});
export const DaySchema = z.object({
  id: z.number().int(),
  dayNumber: z.number().int(),
  title: z.string().nullable(),
  description: z.string().nullable(),
  items: z.array(ItemSchema),
});
export const TourSchema = z.object({
  id: z.number().int(),
  code: z.string(),
  name: z.string(),
  durationDays: z.number().int(),
  status: z.string(),
  createdBy: z.number().int(),
  createdByName: z.string(),
  tourRequestId: z.number().nullable(),
});
export const TourDetailSchema = TourSchema.extend({ days: z.array(DaySchema) });
export const TourPageSchema = paginatedSchema(
  TourSchema.extend({ plannedDayCount: z.number().int() }),
  'TourTemplatePage',
);
export type CreateTour = z.infer<typeof CreateTourSchema>;
export type UpdateTour = z.infer<typeof UpdateTourSchema>;
export type DuplicateTour = z.infer<typeof DuplicateTourSchema>;
export type DayInput = z.infer<typeof DayInputSchema>;
export type TourQuery = z.infer<typeof TourQuerySchema>;
