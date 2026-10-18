import { sql } from 'kysely';
import type { Executor } from '../../db/database.js';

type GroupServiceColumn = 'room_type_id' | 'vehicle_route_id' | 'visa_service_id' | 'menu_package_id' | 'ticket_type_id';

/**
 * Số dịch vụ đoàn (`tour_group_service`) đang dùng một dịch vụ. Bảng chỉ có ở DB 57 bảng (06/08) →
 * trả 0 khi bảng không tồn tại để chạy được cả trên DB của 00_init.sql.
 */
export async function countTourGroupServices(db: Executor, column: GroupServiceColumn, id: number) {
  const res = await sql<{ n: string | number | null }>`
    SELECT CASE WHEN to_regclass('bbk_travel.tour_group_service') IS NULL THEN 0
      ELSE (SELECT count(*) FROM bbk_travel.tour_group_service WHERE ${sql.ref(column)} = ${id}) END AS n`.execute(
    db,
  );
  return Number(res.rows[0]?.n ?? 0);
}
