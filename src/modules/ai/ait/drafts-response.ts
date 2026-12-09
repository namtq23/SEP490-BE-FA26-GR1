import { budgetFit } from '../suggestions/scoring.js';
import type { DraftRow, DraftStoredPlan } from './drafts.repository.js';
import type { ItineraryPlan } from './planning.types.js';

/** Dạng trả về của nháp lịch trình (bỏ meta nội bộ, vị trí snapshot của thao tác). */
export const publicPlan = (p: DraftStoredPlan): ItineraryPlan => ({
  title: p.title,
  days: p.days,
  assumptions: p.assumptions,
  openQuestions: p.openQuestions,
});
export const version = (v: Date | string) => new Date(v).toISOString();
export function draftResponse(
  row: DraftRow,
  request: { updatedAt: Date | string; budgetPerPerson: unknown; budgetCurrency: string | null },
) {
  return {
    id: row.id,
    mode: row.mode,
    baseTourId: row.baseTourId,
    marketSegmentId: row.marketSegmentId,
    stale: version(row.requestVersion) !== version(request.updatedAt),
    score: Number(row.score),
    scoreParts: row.scoreParts,
    estimate: {
      pricePerPerson: row.estimatedPricePerPerson === null ? null : Number(row.estimatedPricePerPerson),
      currency: row.estimateCurrency,
      missingPriceCount: row.missingPriceCount,
      /** Lý do không ước được giá (thiếu ngày/phân khúc/tỷ giá, lỗi nghiệp vụ…); null khi ước được. */
      error: row.plan.meta.estimateError ?? null,
      ...budgetFit(
        row.estimatedPricePerPerson === null ? null : Number(row.estimatedPricePerPerson),
        request.budgetPerPerson === null ? null : Number(request.budgetPerPerson),
        row.estimateCurrency === (request.budgetCurrency ?? 'USD'),
        row.missingPriceCount,
      ),
    },
    plan: publicPlan(row.plan),
    ops: row.ops.map(({ itemIndex: _index, item: _item, ...op }) => op),
    violations: row.violations,
    warnings: row.plan.meta.warnings,
    createdAt: version(row.createdAt),
    appliedTourId: row.appliedTourId,
    appliedAt: row.appliedAt ? version(row.appliedAt) : null,
  };
}
