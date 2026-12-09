import { sql } from 'kysely';
import type { Executor } from '../../../db/database.js';

/** BE-AIT-11: thống kê thư viện tour mẫu để dựng khung ngày COMPOSE. */
export const planningComposeRepository = {
  /** Số ngày trung bình một tour mẫu ACTIVE (không phải bản clone báo giá) dành cho mỗi khu vực. */
  async templateDaysPerArea(db: Executor, areaIds: number[]) {
    if (!areaIds.length) return new Map<number, number>();
    const { rows } = await sql<{ areaId: number; avgDays: string }>`
      SELECT x.area_id AS "areaId", count(*)::numeric / count(DISTINCT x.tour_id) AS "avgDays"
      FROM (
        SELECT d.tour_id, coalesce(tda.administrative_area_id, d.administrative_area_id) AS area_id
        FROM bbk_travel.tour_day d
        JOIN bbk_travel.tour t ON t.id = d.tour_id
        LEFT JOIN bbk_travel.tour_day_area tda ON tda.tour_day_id = d.id
        WHERE t.status = 'ACTIVE'
          AND NOT EXISTS (SELECT 1 FROM bbk_travel.quotation q WHERE q.tour_id = t.id)
      ) x
      WHERE x.area_id = ANY(${areaIds})
      GROUP BY x.area_id
    `.execute(db);
    return new Map(rows.map((r) => [Number(r.areaId), Number(r.avgDays)]));
  },
};
