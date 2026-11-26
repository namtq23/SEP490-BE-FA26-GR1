import { sql } from 'kysely';
import type { Executor } from '../../db/database.js';

type GroupServiceColumn = 'room_type_id' | 'vehicle_route_id' | 'visa_service_id' | 'menu_package_id' | 'ticket_type_id';

/**
 * Số dịch vụ đoàn (`tour_group_service`) đang dùng một dịch vụ. Bảng chỉ có ở DB 57 bảng (06/08) →
 * trả 0 khi bảng không tồn tại để chạy được cả trên DB của 00_init.sql.
 *
 * Phải kiểm tra bảng tồn tại ở một câu lệnh SQL riêng: Postgres phân giải tên bảng của *mọi* nhánh
 * CASE khi lập kế hoạch truy vấn (không chỉ nhánh được chạy), nên nhánh ELSE tham chiếu bảng không
 * tồn tại vẫn làm cả câu lệnh lỗi "relation does not exist" — to_regclass trong cùng câu lệnh không
 * che được lỗi này.
 */
export async function countTourGroupServices(db: Executor, column: GroupServiceColumn, id: number) {
  const exists = await sql<{ reg: string | null }>`SELECT to_regclass('bbk_travel.tour_group_service') AS reg`.execute(
    db,
  );
  if (exists.rows[0]?.reg == null) return 0;
  const res = await sql<{ n: string | number | null }>`
    SELECT count(*) AS n FROM bbk_travel.tour_group_service WHERE ${sql.ref(column)} = ${id}`.execute(db);
  return Number(res.rows[0]?.n ?? 0);
}
