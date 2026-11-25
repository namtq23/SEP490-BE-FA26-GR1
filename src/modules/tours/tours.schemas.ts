import { z } from '../../docs/zod.js';
import { PaginationQuerySchema, paginatedSchema } from '../../shared/http/pagination.js';
import { ResourceInputSchema } from './tour-resources.schemas.js';
import { MEAL_CODES, mealsAllowed } from './tour-meals.js';

export const category = z.enum(['ACCOMMODATION', 'TRANSPORT', 'VISA', 'DINING', 'ATTRACTION']);
const title = z.string().trim().max(200);
export const ItemInputSchema = z.strictObject({
  id: z.number().int().positive().optional(),
  description: z.string().trim().min(1).max(4000),
  serviceCategory: category.nullable(),
  quantity: z.number().positive().max(9999999999.99).nullable(),
  unit: z.string().trim().max(50).nullable(),
  resource: ResourceInputSchema.optional(),
  /**
   * Bữa dịch vụ đảm nhận: B sáng · L trưa · D tối (UC-T03). Nhà hàng: bất kỳ; khách sạn: chỉ B (ăn sáng gồm
   * trong giá phòng). Bỏ qua = giữ nguyên bữa đang có.
   */
  meals: z.array(z.enum(MEAL_CODES)).max(3).optional(),
});
export const DayInputSchema = z.strictObject({
  title,
  description: z.string().trim().max(20000).nullable(),
  /** Khu vực (tỉnh/thành) của ngày. Bỏ qua = giữ nguyên; null = xoá khu vực. */
  administrativeAreaId: z.number().int().positive().nullable().optional(),
  /** Danh sách khu vực (tỉnh/thành) của ngày. Bỏ qua = giữ nguyên; [] = xoá hết. */
  administrativeAreaIds: z.array(z.number().int().positive()).max(20).optional(),
  /** Số đêm nghỉ lại cuối ngày (0 = không nghỉ đêm). Bỏ qua = giữ nguyên. */
  nights: z.number().int().min(0).max(60).optional(),
  items: z
    .array(ItemInputSchema)
    .max(100)
    .refine(
      (rows) =>
        new Set(rows.flatMap((r) => (r.id === undefined ? [] : [r.id]))).size ===
        rows.filter((r) => r.id !== undefined).length,
      'Một dịch vụ không thể xuất hiện hai lần.',
    )
    .refine(
      (rows) => rows.every((r) => r.meals === undefined || mealsAllowed(r.serviceCategory, r.meals)),
      'Bữa ăn chỉ áp dụng cho nhà hàng (sáng/trưa/tối) và khách sạn (ăn sáng).',
    ),
});
const description = z
  .string()
  .trim()
  .max(2000)
  .transform((v) => v || null)
  .nullable();
export const CreateTourSchema = z
  .strictObject({
    name: z.string().trim().min(1).max(255),
    description: description.optional(),
    durationDays: z.number().int().min(1).max(60),
    dayTitles: z.array(title).min(1).max(60),
    /** Yêu cầu tour đối tác sinh ra tour này (UC-T02) — bỏ trống khi lập tour mẫu thường. */
    tourRequestId: z.number().int().positive().nullable().optional(),
  })
  .refine((v) => v.dayTitles.length === v.durationDays, 'Cần đủ tiêu đề cho từng ngày.');
export const DuplicateTourSchema = z.strictObject({
  name: z.string().trim().min(1).max(255).optional(),
});
export const UpdateTourSchema = z.strictObject({
  name: z.string().trim().min(1).max(255),
  description: description.optional(),
  durationDays: z.number().int().min(1).max(60),
});
/** Thứ tự ngày mới: order[i] = số ngày cũ đứng ở vị trí i+1 (vd đổi ngày 2 ↔ 5: [1,5,3,4,2]). */
export const DayOrderSchema = z.strictObject({
  order: z.array(z.number().int().min(1).max(60)).min(1).max(60),
});
/** Chèn một ngày trống vào vị trí `at` (1 = đầu tour, số ngày + 1 = cuối tour). */
export const InsertDaySchema = z.strictObject({ at: z.number().int().min(1).max(60) });
/** Nháp = chỉ người tạo thấy; Hoàn tất = dùng chung cho mọi seller. */
export const TourStatusSchema = z.strictObject({ status: z.enum(['DRAFT', 'ACTIVE']) });
const days = z.coerce.number().int().min(1).max(60);
export const TourQuerySchema = PaginationQuerySchema.extend({
  search: z.string().trim().max(255).optional(),
  durationDays: days.optional(),
  /** Khoảng thời lượng (ngày), dùng cho nhóm lọc 1–2 / 3–4 / 5–7 / trên 7 ngày. */
  minDays: days.optional(),
  maxDays: days.optional(),
  /** DRAFT = nháp của chính người gọi (nháp người khác không bao giờ hiện); ACTIVE = Hoàn tất. */
  status: z.enum(['DRAFT', 'ACTIVE']).optional(),
  /** `me` = tour của người gọi, hoặc id người tạo. */
  createdBy: z
    .string()
    .regex(/^(me|[1-9]\d*)$/, 'createdBy là "me" hoặc id người dùng')
    .optional(),
});
export const TourCreatorSchema = z.object({
  id: z.number().int(),
  name: z.string(),
  tourCount: z.number().int(),
});
export const DayParamSchema = z.object({
  id: z.coerce.number().int().positive(),
  dayNumber: z.coerce.number().int().min(1).max(60),
});
export const ItemSchema = ItemInputSchema.extend({
  id: z.number().int(),
  itemOrder: z.number().int(),
  meals: z.array(z.enum(MEAL_CODES)),
  roomTypeId: z.number().nullable(),
  vehicleRouteId: z.number().nullable(),
  vehicleTypeId: z.number().nullable(),
  visaServiceId: z.number().nullable(),
  menuPackageId: z.number().nullable(),
  ticketTypeId: z.number().nullable(),
  servicePriceId: z.number().nullable(),
  /** NCC đã gắn với dịch vụ (null = chưa gắn NCC). */
  supplierId: z.number().int().nullable(),
  supplierName: z.string().nullable(),
});
export const DaySchema = z.object({
  id: z.number().int(),
  dayNumber: z.number().int(),
  title: z.string().nullable(),
  description: z.string().nullable(),
  administrativeAreaId: z.number().int().nullable(),
  /** Danh sách ID khu vực của ngày. */
  administrativeAreaIds: z.array(z.number().int()).optional(),
  /** Tên khu vực để hiển thị (null khi chưa chọn). */
  areaName: z.string().nullable(),
  /** Danh sách tên khu vực để hiển thị. */
  areaNames: z.array(z.string()).optional(),
  nights: z.number().int(),
  items: z.array(ItemSchema),
});
export const TourSchema = z.object({
  id: z.number().int(),
  code: z.string(),
  name: z.string(),
  description: z.string().nullable(),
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
export type TourStatus = z.infer<typeof TourStatusSchema>;
export type DayOrder = z.infer<typeof DayOrderSchema>;
export type InsertDay = z.infer<typeof InsertDaySchema>;
export type DayInput = z.infer<typeof DayInputSchema>;
export type TourQuery = z.infer<typeof TourQuerySchema>;
export type TourListQuery = Omit<TourQuery, 'createdBy'> & { createdById?: number };
