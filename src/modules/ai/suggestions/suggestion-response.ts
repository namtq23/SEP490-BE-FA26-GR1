import { budgetFit } from './scoring.js';
import type { SuggestionRow } from './suggestions.repository.js';

export const NO_MATCH_NOTE =
  'Chưa có tour mẫu phù hợp (trùng khu vực, lệch ≤ 1 ngày): tạo tour mới gắn với yêu cầu.';

/** Ngân sách khách mỗi người (tiền tệ trống coi như USD). */
export type Budget = { amount: number | null; currency: string };

/** Hàng đã lưu → response của endpoints.md §3 (so ngân sách tính lúc đọc). */
export function toResponse(
  now: Date,
  requestId: number,
  rows: (SuggestionRow & { createdAt?: Date })[],
  budget: Budget,
) {
  const computedAt = rows.reduce<Date | null>(
    (m, r) => (r.createdAt && (!m || r.createdAt > m) ? r.createdAt : m),
    null,
  );
  return {
    requestId,
    computedAt: (computedAt ?? now).toISOString(),
    candidates: rows.map((r) => {
      const { meta, ...scoreParts } = r.scoreParts;
      const price = r.estimatedPricePerPerson === null ? null : Number(r.estimatedPricePerPerson);
      return {
        tourId: r.tourId,
        name: meta.name,
        kind: meta.kind,
        rank: r.rank,
        score: r.score,
        scoreParts,
        estimate:
          price === null
            ? null
            : {
                pricePerPerson: price,
                currency: meta.currency ?? 'USD',
                paying: meta.paying,
                foc: meta.foc,
                missingPriceCount: r.missingPriceCount,
                ...budgetFit(
                  price,
                  budget.amount,
                  budget.currency === (meta.currency ?? 'USD'),
                  r.missingPriceCount,
                ),
              },
        ...(price === null && { estimateError: meta.estimateError }),
        reason: r.reason,
        differences: r.differences ?? [],
        confirmedCount: meta.confirmedCount,
        ...(r.marketFit ? { ...r.marketFit, marketNote: r.marketNote ?? null } : {}),
      };
    }),
    excluded: { tooFewMatches: rows.length === 0, note: rows.length ? null : NO_MATCH_NOTE },
  };
}
