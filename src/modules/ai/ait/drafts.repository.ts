import { sql } from 'kysely';
import type { Executor } from '../../../db/database.js';
import type { ItineraryPlan, PlanCandidate, PlanRules, PlanOperation, PlanIssue } from './planning.types.js';
export interface DraftStoredPlan extends ItineraryPlan {
  meta: {
    basePlan: ItineraryPlan | null;
    rules: PlanRules;
    candidates: PlanCandidate[];
    warnings: PlanIssue[];
    baseFingerprint: string | null;
    estimateError: string | null;
  };
}
export interface DraftRow {
  id: number;
  tourRequestId: number;
  mode: string;
  baseTourId: number | null;
  marketSegmentId: number | null;
  plan: DraftStoredPlan;
  ops: PlanOperation[];
  violations: PlanIssue[];
  score: number;
  scoreParts: Record<string, number>;
  estimatedPricePerPerson: number | null;
  estimateCurrency: string | null;
  missingPriceCount: number;
  requestVersion: Date;
  statVersion: Date | null;
  createdBy: number;
  createdAt: Date;
  appliedTourId: number | null;
  appliedOpIds: string[] | null;
  appliedAt: Date | null;
  confirmedAt: Date | null;
}
export const draftsRepository = {
  async list(db: Executor, requestId: number) {
    return (
      await sql<DraftRow>`SELECT * FROM itinerary_draft WHERE tour_request_id=${requestId} ORDER BY created_at DESC,id DESC`.execute(
        db,
      )
    ).rows;
  },
  async get(db: Executor, requestId: number, id: number, lock = false) {
    return (
      await sql<DraftRow>`SELECT * FROM itinerary_draft WHERE id=${id} AND tour_request_id=${requestId} ${lock ? sql`FOR UPDATE` : sql``}`.execute(
        db,
      )
    ).rows[0];
  },
  async create(
    db: Executor,
    input: Omit<
      DraftRow,
      'id' | 'createdAt' | 'appliedTourId' | 'appliedOpIds' | 'appliedAt' | 'confirmedAt'
    >,
  ) {
    const { rows } =
      await sql<DraftRow>`INSERT INTO itinerary_draft(tour_request_id,mode,base_tour_id,market_segment_id,plan,ops,violations,score,score_parts,estimated_price_per_person,estimate_currency,missing_price_count,request_version,stat_version,created_by)
      VALUES(${input.tourRequestId},${input.mode},${input.baseTourId},${input.marketSegmentId},${JSON.stringify(input.plan)}::jsonb,${JSON.stringify(input.ops)}::jsonb,${JSON.stringify(input.violations)}::jsonb,${input.score},${JSON.stringify(input.scoreParts)}::jsonb,${input.estimatedPricePerPerson},${input.estimateCurrency},${input.missingPriceCount},${input.requestVersion},${input.statVersion},${input.createdBy}) RETURNING *`.execute(
        db,
      );
    return rows[0]!;
  },
  apply: (db: Executor, id: number, tourId: number, opIds: string[]) =>
    sql`UPDATE itinerary_draft SET applied_tour_id=${tourId},applied_op_ids=${opIds}::text[],applied_at=CURRENT_TIMESTAMP WHERE id=${id}`.execute(
      db,
    ),
  statVersion: async (db: Executor) =>
    (
      await sql<{
        version: Date | null;
      }>`SELECT max(computed_at) AS version FROM market_preference_stat`.execute(db)
    ).rows[0]?.version ?? null,
  async rootTour(db: Executor, id: number) {
    return (
      (
        await sql<{
          id: number;
        }>`SELECT coalesce(root.id,t.id) AS id FROM tour t LEFT JOIN tour root ON root.code=regexp_replace(t.code,'(-BS[0-9]+)+$','') WHERE t.id=${id}`.execute(
          db,
        )
      ).rows[0]?.id ?? id
    );
  },
};
