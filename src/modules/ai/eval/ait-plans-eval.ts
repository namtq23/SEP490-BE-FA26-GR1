import { z } from 'zod';
import type { ItineraryPlan } from '../ait/planning.types.js';

/**
 * Bộ eval `plans` và `ranking` (§10.2). Dữ liệu là yêu cầu và tour có thật trong DB:
 * mỗi ca chỉ trỏ tới ID, nên file JSON không chứa thông tin khách.
 */
export const AitPlanCaseSchema = z
  .object({
    id: z.string().min(1),
    synthetic: z.boolean(),
    tourRequestId: z.number().int().positive(),
    mode: z.enum(['FROM_CUSTOMER', 'FROM_TEMPLATE', 'COMPOSE']),
    baseTourId: z.number().int().positive().optional(),
    /** Tour Sale thật sự đã gửi khách cho yêu cầu này. */
    referenceTourId: z.number().int().positive(),
    actor: z.string().default('SALE-01'),
    note: z.string().optional(),
  })
  .refine((c) => c.mode !== 'FROM_TEMPLATE' || c.baseTourId !== undefined, {
    message: 'FROM_TEMPLATE cần baseTourId',
    path: ['baseTourId'],
  });
export type AitPlanCase = z.infer<typeof AitPlanCaseSchema>;

export const AitRankingCaseSchema = z.object({
  id: z.string().min(1),
  synthetic: z.boolean(),
  tourRequestId: z.number().int().positive(),
  /** Tour Sale đã chọn để lập báo giá. */
  chosenTourId: z.number().int().positive(),
  actor: z.string().default('SALE-01'),
  note: z.string().optional(),
});
export type AitRankingCase = z.infer<typeof AitRankingCaseSchema>;

export const PLAN_TARGETS = {
  noHardErrorRate: 0.95,
  retention: 0.7,
  p95LatencyMs: 25_000,
  maxRepairRounds: 2,
};
export const RANKING_TARGETS = { top3Rate: 0.75 };
/** Giai đoạn 1 có hai chế độ; spec cần 10 ca thật mỗi chế độ (COMPOSE thuộc giai đoạn 2). */
export const PLAN_CASES_PER_MODE = 10;
export const RANKING_CASES = 20;

type EntityRef = { type: string; id: number };

/** Dịch vụ của lịch trình, quy về cùng khoá với `preferencesRepository.entities`. */
export function planEntityKeys(plan: Pick<ItineraryPlan, 'days'>): Set<string> {
  const keys = new Set<string>();
  for (const item of plan.days.flatMap((d) => d.items)) {
    if (item.hotelId) keys.add(`HOTEL:${item.hotelId}`);
    if (item.restaurantId) keys.add(`RESTAURANT:${item.restaurantId}`);
    if (item.attractionId) keys.add(`ATTRACTION:${item.attractionId}`);
    if (item.vehicleRouteId) keys.add(`VEHICLE_ROUTE:${item.vehicleRouteId}`);
  }
  return keys;
}

/** "Saler giữ ≥ 70% dịch vụ": phần dịch vụ AI đề xuất còn nằm trong tour Sale đã gửi. */
export function retention(plan: Pick<ItineraryPlan, 'days'>, reference: EntityRef[]) {
  const proposed = planEntityKeys(plan);
  const kept = new Set(reference.map((r) => `${r.type}:${r.id}`));
  const keptCount = [...proposed].filter((k) => kept.has(k)).length;
  return { proposed: proposed.size, kept: keptCount, ratio: proposed.size ? keptCount / proposed.size : 0 };
}

export function evaluateAitPlan(
  c: AitPlanCase,
  run: { plan: ItineraryPlan; violations: { code: string }[]; modelCalls: number; latencyMs: number },
  reference: EntityRef[],
) {
  const repairRounds = Math.max(0, run.modelCalls - 1);
  const kept = retention(run.plan, reference);
  return {
    id: c.id,
    synthetic: c.synthetic,
    mode: c.mode,
    hardErrors: run.violations.length,
    violationCodes: [...new Set(run.violations.map((v) => v.code))],
    repairRounds,
    passedHardChecks: run.violations.length === 0 && repairRounds <= PLAN_TARGETS.maxRepairRounds,
    proposed: kept.proposed,
    kept: kept.kept,
    retention: kept.ratio,
    latencyMs: run.latencyMs,
  };
}
export type AitPlanRow =
  ReturnType<typeof evaluateAitPlan> | { id: string; synthetic: boolean; mode: string; error: string };

export function percentile(values: number[], p: number) {
  if (!values.length) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.ceil(p * sorted.length) - 1)]!;
}

export function summarizeAitPlans(rows: AitPlanRow[]) {
  const done = rows.filter((r): r is ReturnType<typeof evaluateAitPlan> => !('error' in r));
  const ratio = (a: number, b: number) => (b ? a / b : 0);
  const noHardErrorRate = ratio(done.filter((r) => r.passedHardChecks).length, rows.length);
  const meanRetention = ratio(
    done.reduce((s, r) => s + r.retention, 0),
    done.length,
  );
  const p95LatencyMs = percentile(
    done.map((r) => r.latencyMs),
    0.95,
  );
  const realByMode = (mode: string) => rows.filter((r) => !r.synthetic && r.mode === mode).length;
  return {
    cases: rows.length,
    errors: rows.length - done.length,
    realCases: {
      FROM_CUSTOMER: realByMode('FROM_CUSTOMER'),
      FROM_TEMPLATE: realByMode('FROM_TEMPLATE'),
      COMPOSE: realByMode('COMPOSE'),
    },
    noHardErrorRate,
    meanRetention,
    p95LatencyMs,
    targets: PLAN_TARGETS,
    qualityPassed:
      rows.length > 0 &&
      noHardErrorRate >= PLAN_TARGETS.noHardErrorRate &&
      meanRetention >= PLAN_TARGETS.retention &&
      p95LatencyMs < PLAN_TARGETS.p95LatencyMs,
    corpusReady:
      // §10.2: 30 yêu cầu, 10 mỗi chế độ (COMPOSE từ GĐ2, BE-AIT-11).
      (['FROM_CUSTOMER', 'FROM_TEMPLATE', 'COMPOSE'] as const).every(
        (m) => realByMode(m) >= PLAN_CASES_PER_MODE,
      ),
  };
}

export function evaluateAitRanking(
  c: AitRankingCase,
  run: { tourIds: number[]; latencyMs: number; fitConfidence: string | null },
) {
  const index = run.tourIds.indexOf(c.chosenTourId);
  const rank = index < 0 ? null : index + 1;
  return {
    id: c.id,
    synthetic: c.synthetic,
    rank,
    top3: rank !== null && rank <= 3,
    candidates: run.tourIds.length,
    /** Spec chọn yêu cầu thuộc thị trường đã có feedback STRONG; ca khác chỉ để tham khảo. */
    fitConfidence: run.fitConfidence,
    latencyMs: run.latencyMs,
  };
}
export type AitRankingRow =
  ReturnType<typeof evaluateAitRanking> | { id: string; synthetic: boolean; error: string };

export function summarizeAitRanking(rows: AitRankingRow[]) {
  const done = rows.filter((r): r is ReturnType<typeof evaluateAitRanking> => !('error' in r));
  const top3Rate = rows.length ? done.filter((r) => r.top3).length / rows.length : 0;
  const realStrong = done.filter((r) => !r.synthetic && r.fitConfidence === 'STRONG').length;
  return {
    cases: rows.length,
    errors: rows.length - done.length,
    realStrongCases: realStrong,
    notStrongCases: done.filter((r) => r.fitConfidence !== 'STRONG').length,
    top3Rate,
    targets: RANKING_TARGETS,
    qualityPassed: rows.length > 0 && top3Rate >= RANKING_TARGETS.top3Rate,
    corpusReady: realStrong >= RANKING_CASES,
  };
}
