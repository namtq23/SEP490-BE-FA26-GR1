import { sql } from 'kysely';
import type { Executor } from '../../../db/database.js';

/**
 * Nguồn soạn sẵn ca eval `plans`/`ranking` từ dữ liệu thật (chỉ lấy ID, không lấy nội dung khách).
 * Kết quả là bản nháp: nhóm rà lại từng ca trước khi đưa vào bộ đánh giá.
 */
export const aitCasesRepository = {
  /** Yêu cầu có gợi ý được Sale chọn (bấm lập báo giá từ tour gợi ý). */
  async acceptedSuggestions(db: Executor) {
    const { rows } = await sql<{ tourRequestId: number; tourId: number; marketSegmentId: number | null }>`
      SELECT DISTINCT ON (s.tour_request_id) s.tour_request_id AS "tourRequestId", s.tour_id AS "tourId",
        r.market_segment_id AS "marketSegmentId"
      FROM bbk_travel.tour_request_suggestion s
      JOIN bbk_travel.tour_request r ON r.id = s.tour_request_id
      WHERE s.accepted_at IS NOT NULL
      ORDER BY s.tour_request_id, s.accepted_at DESC`.execute(db);
    return rows.map((r) => ({
      ...r,
      tourRequestId: Number(r.tourRequestId),
      tourId: Number(r.tourId),
      marketSegmentId: r.marketSegmentId === null ? null : Number(r.marketSegmentId),
    }));
  },
  /**
   * Chương trình Sale đã gửi khách cho một yêu cầu: bản QG của báo giá SENT/CONFIRMED lập từ tour
   * gắn với yêu cầu (tour.tour_request_id), mới nhất trước.
   */
  async sentPrograms(db: Executor) {
    const { rows } = await sql<{ tourRequestId: number; programTourId: number; hasItinerary: boolean }>`
      SELECT DISTINCT ON (t.tour_request_id) t.tour_request_id AS "tourRequestId", p.id AS "programTourId",
        coalesce(jsonb_array_length(CASE WHEN jsonb_typeof(r.extraction->'itinerary') = 'array'
          THEN r.extraction->'itinerary' END), 0) > 0 AS "hasItinerary"
      FROM bbk_travel.tour t
      JOIN bbk_travel.tour_request r ON r.id = t.tour_request_id
      JOIN bbk_travel.tour p ON p.id = t.id OR p.code LIKE 'QG-' || t.id || '-%'
      JOIN bbk_travel.quotation q ON q.tour_id = p.id AND q.status IN ('SENT', 'CONFIRMED')
      ORDER BY t.tour_request_id, q.id DESC`.execute(db);
    return rows.map((r) => ({
      ...r,
      tourRequestId: Number(r.tourRequestId),
      programTourId: Number(r.programTourId),
    }));
  },
  /** Mã → id, để ca eval dùng mã ổn định giữa các DB (yêu cầu theo request_code, tour theo code). */
  async idsByCode(db: Executor, codes: { requests: string[]; tours: string[] }) {
    const [requests, tours] = await Promise.all([
      codes.requests.length
        ? db
            .selectFrom('tourRequest')
            .select(['id', 'requestCode'])
            .where('requestCode', 'in', codes.requests)
            .execute()
        : [],
      codes.tours.length
        ? db.selectFrom('tour').select(['id', 'code']).where('code', 'in', codes.tours).execute()
        : [],
    ]);
    return {
      requests: new Map(requests.map((r) => [r.requestCode, Number(r.id)])),
      tours: new Map(tours.map((t) => [t.code, Number(t.id)])),
    };
  },
};
