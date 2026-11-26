import { describe, expect, it } from 'vitest';
import {
  budgetFit,
  daysScore,
  jaccard,
  marketScore,
  scoreCandidate,
  starsScore,
  WEIGHTS,
} from './scoring.js';

const today = new Date('2026-11-26T00:00:00Z');

describe('suggestion scoring', () => {
  it('uses the spec weights (sum 1)', () => {
    expect(Object.values(WEIGHTS).reduce((a, b) => a + b, 0)).toBeCloseTo(1, 10);
  });

  it('scores areas by Jaccard and days by exact/±1', () => {
    expect(jaccard([1, 17, 19], [1, 17, 19])).toBe(1);
    expect(jaccard([1, 17, 19], [17, 19])).toBeCloseTo(2 / 3);
    expect(jaccard([1], [])).toBe(0);
    expect([daysScore(4, 4), daysScore(4, 3), daysScore(4, 6), daysScore(null, 3)]).toEqual([1, 0.5, 0, 0.5]);
  });

  it('scores hotel stars by distance and keeps unknowns neutral', () => {
    expect(starsScore(4, [4, 3])).toBe(1);
    expect(starsScore(4, [3])).toBe(0.5);
    expect(starsScore(5, [3])).toBe(0);
    expect(starsScore(null, [4])).toBe(0.5);
    expect(starsScore(4, [])).toBe(0.5);
  });

  it('rewards confirmations for the same market, decaying by age', () => {
    const recent = { '2': { count: 3, lastConfirmedAt: '2026-11-26T00:00:00Z' } };
    expect(marketScore(2, recent, today)).toBe(1);
    expect(marketScore(2, { '2': { count: 3, lastConfirmedAt: '2025-11-26T00:00:00Z' } }, today)).toBeCloseTo(
      0.5,
      2,
    );
    expect(marketScore(2, { '2': { count: 1, lastConfirmedAt: null } }, today)).toBeCloseTo(1 / 3);
    expect(marketScore(3, recent, today)).toBe(0);
    expect(marketScore(null, recent, today)).toBe(0);
  });

  it('combines the five parts into an explainable total', () => {
    const r = scoreCandidate(
      { areaIds: [1, 17, 19], durationDays: 4, stars: 4, marketSegmentId: 2 },
      {
        areaIds: [1, 17, 19],
        durationDays: 4,
        hotelStars: [4],
        markets: { '2': { count: 3, lastConfirmedAt: '2026-11-26T00:00:00Z' } },
        semantic: 0.74,
      },
      today,
    );
    expect(r.parts).toEqual({ area: 1, days: 1, stars: 1, market: 1, semantic: 0.74 });
    expect(r.score).toBeCloseTo(0.35 + 0.15 + 0.1 + 0.15 + 0.25 * 0.74, 4);
  });

  it('compares the estimate with the budget within ±5%, only in the same currency', () => {
    expect(budgetFit(176.4, 180, true)).toEqual({ withinBudget: true, budgetGap: -3.6 });
    expect(budgetFit(188, 180, true)).toEqual({ withinBudget: true, budgetGap: 8 });
    expect(budgetFit(194.9, 180, true)).toEqual({ withinBudget: false, budgetGap: 14.9 });
    expect(budgetFit(176, 5000, false)).toEqual({ withinBudget: null, budgetGap: null });
    expect(budgetFit(null, 180, true)).toEqual({ withinBudget: null, budgetGap: null });
    // Thiếu giá: giá là mức sàn — chưa vượt thì không kết luận, đã vượt thì chắc chắn vượt.
    expect(budgetFit(0, 180, true, 7)).toEqual({ withinBudget: null, budgetGap: -180 });
    expect(budgetFit(200, 180, true, 2)).toEqual({ withinBudget: false, budgetGap: 20 });
  });
});
