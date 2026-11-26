import { sql } from 'kysely';
import type { Executor } from '../../../db/database.js';

export interface CandidateRow {
  id: number;
  name: string;
  durationDays: number;
  areaIds: number[];
  hotelStars: number[];
}

export interface ConfirmedRow {
  templateId: number;
  quotationId: number;
  marketSegmentId: number;
  confirmedAt: string | null;
}

/** Ứng viên gợi ý chuyến (spec BE-AIR §6.3 bước 1) — lọc bằng SQL trước khi tìm vector. */
export const candidatesRepository = {
  /**
   * Tour mẫu ACTIVE (không phải bản clone báo giá), số ngày lệch ≤ 1 (khi biết), có ít nhất 1 tỉnh trùng.
   * Khu vực của tour = tỉnh của ngày (tour_day) ∪ tour_day_area; số sao = KS gắn trong dịch vụ.
   */
  async templates(db: Executor, areaIds: number[], durationDays: number | null): Promise<CandidateRow[]> {
    if (!areaIds.length) return [];
    const { rows } = await sql<CandidateRow>`
      WITH tour_areas AS (
        SELECT d.tour_id, d.administrative_area_id AS area_id
          FROM bbk_travel.tour_day d WHERE d.administrative_area_id IS NOT NULL
        UNION
        SELECT d.tour_id, a.administrative_area_id
          FROM bbk_travel.tour_day d JOIN bbk_travel.tour_day_area a ON a.tour_day_id = d.id
      )
      SELECT t.id, t.name, t.duration_days AS "durationDays",
        (SELECT coalesce(array_agg(DISTINCT ta.area_id), '{}') FROM tour_areas ta WHERE ta.tour_id = t.id) AS "areaIds",
        (SELECT coalesce(array_agg(DISTINCT h.star_rating) FILTER (WHERE h.star_rating IS NOT NULL), '{}')
           FROM bbk_travel.tour_day d
           JOIN bbk_travel.tour_item i ON i.tour_day_id = d.id
           JOIN bbk_travel.room_type rt ON rt.id = i.room_type_id
           JOIN bbk_travel.hotel h ON h.id = rt.hotel_id
          WHERE d.tour_id = t.id) AS "hotelStars"
      FROM bbk_travel.tour t
      WHERE t.status = 'ACTIVE'
        AND NOT EXISTS (SELECT 1 FROM bbk_travel.quotation q WHERE q.tour_id = t.id)
        AND (${durationDays}::int IS NULL OR abs(t.duration_days - ${durationDays}::int) <= 1)
        AND EXISTS (SELECT 1 FROM tour_areas ta WHERE ta.tour_id = t.id
                      AND ta.area_id = ANY(${areaIds}::bigint[]))
      ORDER BY t.id`.execute(db);
    return rows.map((r) => ({
      ...r,
      id: Number(r.id),
      areaIds: r.areaIds.map(Number),
      hotelStars: r.hotelStars.map(Number),
    }));
  },

  /** Báo giá đã chốt của các chương trình nhân từ các tour mẫu này (mã tour clone `QG-<idMẫu>-…`). */
  async confirmed(db: Executor, templateIds: number[]): Promise<ConfirmedRow[]> {
    if (!templateIds.length) return [];
    const { rows } = await sql<ConfirmedRow>`
      SELECT s.template_id AS "templateId", s.id AS "quotationId", s.market_segment_id AS "marketSegmentId",
             s.confirmed_at AS "confirmedAt"
        FROM (
          SELECT q.id, q.market_segment_id, q.confirmed_at,
                 ((regexp_match(t.code, '^QG-(\\d+)-'))[1])::bigint AS template_id
            FROM bbk_travel.quotation q
            JOIN bbk_travel.tour t ON t.id = q.tour_id
           WHERE q.status = 'CONFIRMED' AND q.deleted_at IS NULL AND t.code LIKE 'QG-%'
        ) s
       WHERE s.template_id = ANY(${templateIds}::bigint[])`.execute(db);
    return rows.map((r) => ({
      templateId: Number(r.templateId),
      quotationId: Number(r.quotationId),
      marketSegmentId: Number(r.marketSegmentId),
      confirmedAt: r.confirmedAt ? new Date(r.confirmedAt).toISOString() : null,
    }));
  },

  /** Tên tỉnh, phân khúc, hạng sao để dựng câu truy vấn và câu gửi model. */
  areaNames: async (db: Executor, ids: number[]) =>
    ids.length
      ? db.selectFrom('administrativeArea').select(['id', 'name']).where('id', 'in', ids).execute()
      : [],
  segmentName: (db: Executor, id: number) =>
    db.selectFrom('marketSegment').select('name').where('id', '=', id).executeTakeFirst(),
  tierStars: (db: Executor, id: number) =>
    db.selectFrom('starTier').select('stars').where('id', '=', id).executeTakeFirst(),
};

export type CandidatesRepository = typeof candidatesRepository;
