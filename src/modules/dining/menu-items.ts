import { z } from '../../docs/zod.js';

/**
 * Danh sách món của một suất ăn, lưu JSON trong MỘT cột `menu_package.menu_items` (jsonb,
 * migration 0016). Không lưu ra file riêng và không tách bảng con: suất ăn vẫn là một hàng của
 * ma trận bảng giá nhà hàng, nên FK `price_sheet_cell.menu_package_id` giữ nguyên.
 *
 * Giá/pax KHÔNG nằm ở đây. Giá nhà hàng tính theo PAX và mỗi suất ăn chỉ có MỘT giá (không chia
 * phân khúc thị trường — migration 0017), nhập ở ô bảng giá rồi duyệt, materialize sang
 * `service_price` với `pricing_unit = 'PERSON'`. Để giá trong JSON thì nó ra ngoài luồng duyệt và
 * mất version.
 *
 * DB có CHECK cùng luật (items không rỗng, mỗi món có name không rỗng) để seed/script tay cũng
 * không lọt; zod ở đây là lớp chặn sớm, trả 422 kèm đường dẫn field cho FE.
 */

/** Một món trong suất: tên bắt buộc, ghi chú tuỳ chọn (vd "ít cay", "không hành"). */
export const MenuItemSchema = z
  .object({
    name: z.string().trim().min(1, 'Tên món không được để trống').max(255),
    note: z.string().trim().max(500).nullish(),
  })
  .strict()
  .openapi('MenuItem', { example: { name: 'Gỏi cuốn', note: '' } });

/** Giới hạn số khách của suất; để trống = không giới hạn. Khác `minimumGuests` của cả gói menu. */
const pax = () => z.number().int().positive().max(100000).nullish();

export const MenuItemsSchema = z
  .object({
    minPax: pax(),
    maxPax: pax(),
    items: z.array(MenuItemSchema).min(1, 'Suất ăn phải có ít nhất một món').max(100),
  })
  .strict()
  .refine((v) => v.minPax == null || v.maxPax == null || v.minPax <= v.maxPax, {
    message: 'Số khách tối đa phải từ số khách tối thiểu trở lên',
    path: ['maxPax'],
  })
  .openapi('MenuItems', {
    description: 'Danh sách món của suất ăn. Giá/pax nhập ở bảng giá, không lưu ở đây.',
    example: { minPax: 10, maxPax: null, items: [{ name: 'Gỏi cuốn', note: '' }] },
  });

export type MenuItems = z.output<typeof MenuItemsSchema>;

/**
 * Đọc `menu_items` từ DB: cột là `Json | null` nên hình dữ liệu không được type bảo đảm (dòng cũ,
 * script tay). Sai hình thì trả null thay vì ném lỗi — một suất ăn hỏng JSON không nên làm cả
 * danh sách nhà hàng trả 500; FE hiện "chưa nhập món".
 */
export function parseMenuItems(value: unknown): MenuItems | null {
  if (value == null) return null;
  const parsed = MenuItemsSchema.safeParse(value);
  return parsed.success ? parsed.data : null;
}
