import { describe, expect, it } from 'vitest';
import { draftPlanCases, draftRankingCases } from './ait-cases.js';
import { AitPlanCaseSchema, AitRankingCaseSchema } from './ait-plans-eval.js';

describe('BE-AIT-10 case drafts from real data', () => {
  const accepted = [{ tourRequestId: 1, tourId: 10 }];
  it('drafts ranking cases that validate against the ranking schema', () => {
    const cases = draftRankingCases(accepted);
    expect(cases).toEqual([
      expect.objectContaining({ tourRequestId: 1, chosenTourId: 10, synthetic: false }),
    ]);
    expect(AitRankingCaseSchema.array().safeParse(cases).success).toBe(true);
  });
  it('picks FROM_TEMPLATE when Sale chose a suggestion, FROM_CUSTOMER with an itinerary, else COMPOSE', () => {
    const cases = draftPlanCases(
      [
        { tourRequestId: 1, programTourId: 100, hasItinerary: false },
        { tourRequestId: 2, programTourId: 200, hasItinerary: true },
        { tourRequestId: 3, programTourId: 300, hasItinerary: false },
      ],
      accepted,
    );
    expect(cases.map((c) => [c.tourRequestId, c.mode, c.baseTourId, c.referenceTourId])).toEqual([
      [1, 'FROM_TEMPLATE', 10, 100],
      [2, 'FROM_CUSTOMER', undefined, 200],
      [3, 'COMPOSE', undefined, 300],
    ]);
    expect(AitPlanCaseSchema.array().safeParse(cases).success).toBe(true);
  });
});
