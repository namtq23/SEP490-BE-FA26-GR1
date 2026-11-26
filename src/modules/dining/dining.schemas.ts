import { z } from '../../docs/zod.js';
import { PaginationQuerySchema, paginatedSchema } from '../../shared/http/pagination.js';
import { MenuItemsSchema } from './menu-items.js';

const StatusSchema = z.enum(['ACTIVE', 'INACTIVE']);
export const MealTypeSchema = z.enum(['BREAKFAST', 'LUNCH', 'DINNER', 'SET']).openapi('MealType');

export const RestaurantSchema = z
  .object({
    id: z.number().int(),
    supplierId: z.number().int(),
    name: z.string(),
    address: z.string().nullable(),
    cuisineType: z.string().nullable(),
    status: StatusSchema,
    menuPackageCount: z.number().int(),
    activePriceCount: z.number().int().openapi({ description: 'Giá is_active còn hiệu lực hôm nay' }),
  })
  .openapi('Restaurant');

export const MenuPackageSchema = z
  .object({
    id: z.number().int(),
    restaurantId: z.number().int(),
    name: z.string(),
    mealType: MealTypeSchema.nullable(),
    menuContent: z.string().nullable(),
    menuItems: MenuItemsSchema.nullable().openapi({
      description: 'Danh sách món (JSON một cột). Giá/pax xem ở bảng giá.',
    }),
    minimumGuests: z.number().int().nullable(),
    serviceRef: z.string().openapi({ example: 'MENU:12', description: 'Mã hàng trong ma trận giá' }),
    activePriceCount: z.number().int(),
    isActive: z.boolean().optional(),
  })
  .openapi('MenuPackage');

export const RestaurantDetailSchema = RestaurantSchema.extend({
  supplier: z.object({ id: z.number().int(), code: z.string(), name: z.string(), status: StatusSchema }),
  menuPackages: z.array(MenuPackageSchema),
}).openapi('RestaurantDetail');

export const MenuPackageDetailSchema = MenuPackageSchema.extend({
  restaurant: z.object({ id: z.number().int(), name: z.string(), status: StatusSchema }),
  supplier: z.object({ id: z.number().int(), code: z.string(), name: z.string() }),
}).openapi('MenuPackageDetail');

// ---- BE-DIN-06: tra cứu nhà hàng ----
export const RestaurantListQuerySchema = PaginationQuerySchema.extend({
  supplierId: z.coerce.number().int().positive().optional(),
  status: z.enum(['ACTIVE', 'INACTIVE', 'ALL']).default('ACTIVE'),
  search: z.string().trim().min(1).optional().openapi({ description: 'Tên nhà hàng hoặc tên NCC' }),
  cuisineType: z.string().trim().min(1).optional(),
});
export type RestaurantListQuery = z.output<typeof RestaurantListQuerySchema>;
export const RestaurantPageSchema = paginatedSchema(
  RestaurantSchema.extend({ supplierCode: z.string(), supplierName: z.string() }).openapi(
    'RestaurantListItem',
  ),
  'RestaurantPage',
);

// ---- Ghi ----
const text = (max: number) => z.string().trim().max(max).nullish();
const restaurantFields = {
  name: z.string().trim().min(1).max(255).openapi({ example: 'Nhà hàng Bà Mười' }),
  address: text(2000),
  cuisineType: text(100),
  status: StatusSchema.optional(),
};
export const CreateRestaurantBodySchema = z.object(restaurantFields).openapi('CreateRestaurantBody');
export type CreateRestaurantBody = z.output<typeof CreateRestaurantBodySchema>;
// strict: gửi supplierId → 400 (không đổi NCC).
export const UpdateRestaurantBodySchema = z
  .object(restaurantFields)
  .partial()
  .strict()
  .openapi('UpdateRestaurantBody');
export type UpdateRestaurantBody = z.output<typeof UpdateRestaurantBodySchema>;

const menuFields = {
  name: z.string().trim().min(1).max(255).openapi({ example: 'Set trưa 6 món' }),
  mealType: MealTypeSchema.nullish(),
  menuContent: z.string().trim().max(5000).nullish().openapi({ description: 'Ghi chú tự do' }),
  menuItems: MenuItemsSchema.nullish(),
  minimumGuests: z.number().int().positive().nullish(),
};
export const CreateMenuPackageBodySchema = z.object(menuFields).openapi('CreateMenuPackageBody');
export type CreateMenuPackageBody = z.output<typeof CreateMenuPackageBodySchema>;
// strict: gửi restaurantId → 400.
export const UpdateMenuPackageBodySchema = z
  .object(menuFields)
  .partial()
  .strict()
  .openapi('UpdateMenuPackageBody');
export type UpdateMenuPackageBody = z.output<typeof UpdateMenuPackageBodySchema>;
