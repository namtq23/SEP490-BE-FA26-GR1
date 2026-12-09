import { sql } from 'kysely';
import type { Executor } from '../../../db/database.js';

export const metricsRepository = {
  async read(db: Executor, from: string, to: string) {
    const bounds = sql`created_at >= ${from}::date AND created_at < ${to}::date + interval '1 day'`;
    const [weekly, operations, edits, tokens, feedback] = await Promise.all([
      sql<{ week: string; drafts: number; applied: number; confirmed: number }>`
        SELECT date_trunc('week', created_at)::date::text AS week,
          count(*)::int AS drafts, count(applied_at)::int AS applied,
          count(confirmed_at)::int AS confirmed
        FROM bbk_travel.itinerary_draft WHERE ${bounds} GROUP BY 1 ORDER BY 1`.execute(db),
      sql<{ source: string; proposed: number; selected: number }>`
        SELECT op->>'source' AS source, count(*)::int AS proposed,
          count(*) FILTER (WHERE op->>'opId' = ANY(coalesce(d.applied_op_ids, '{}')))::int AS selected
        FROM bbk_travel.itinerary_draft d CROSS JOIN LATERAL jsonb_array_elements(d.ops) op
        WHERE ${bounds} GROUP BY 1 ORDER BY 1`.execute(db),
      sql<{ count: number }>`SELECT count(*)::int AS count FROM bbk_travel.itinerary_draft_edit e
        JOIN bbk_travel.itinerary_draft d ON d.id=e.draft_id
        WHERE ${bounds} AND e.edited_at >= d.applied_at
        AND e.edited_at < d.applied_at + interval '14 days'`.execute(db),
      sql<{ day: string; inputTokens: number; outputTokens: number; calls: number }>`
        SELECT created_at::date::text AS day, coalesce(sum(input_tokens),0)::int AS input_tokens,
          coalesce(sum(output_tokens),0)::int AS output_tokens, count(*)::int AS calls
        FROM bbk_travel.ai_call_log WHERE ${bounds} AND feature IN ('AIT_PLAN','AIT_OPINION','AIT_TAG')
        GROUP BY 1 ORDER BY 1`.execute(db),
      sql<{
        quarter: string;
        marketSegmentId: number | null;
        aiGenerated: boolean;
        responses: number;
        mean: number | null;
      }>`
        SELECT date_trunc('quarter', f.imported_at)::date::text AS quarter,
          coalesce(f.market_segment_id,q.market_segment_id) AS market_segment_id,
          EXISTS(SELECT 1 FROM bbk_travel.itinerary_draft d WHERE d.applied_tour_id=q.tour_id) AS ai_generated,
          count(*)::int AS responses, avg(s.rating)::float8 AS mean
        FROM bbk_travel.quotation_feedback f JOIN bbk_travel.quotation q ON q.id=f.quotation_id
        LEFT JOIN bbk_travel.quotation_feedback_score s ON s.feedback_id=f.id AND s.criterion_code='OVERALL'
        WHERE f.imported_at >= ${from}::date AND f.imported_at < ${to}::date + interval '1 day'
        GROUP BY 1,2,3 ORDER BY 1,2,3`.execute(db),
    ]);
    return {
      from,
      to,
      weekly: weekly.rows.map((r) => ({
        ...r,
        applicationRate: r.drafts ? r.applied / r.drafts : null,
        confirmationRate: r.applied ? r.confirmed / r.applied : null,
      })),
      operations: operations.rows.map((r) => ({
        ...r,
        selectionRate: r.proposed ? r.selected / r.proposed : null,
      })),
      editedServicesWithin14Days: edits.rows[0]?.count ?? 0,
      dailyUsage: tokens.rows.map((r) => ({ ...r, cost: null })),
      costNote: 'Chưa cấu hình đơn giá model; không suy đoán chi phí từ token.',
      feedbackByMarketQuarter: feedback.rows,
    };
  },
};
