import { describe, expect, it } from 'vitest';
import type { ItineraryPlan } from '../ait/planning.types.js';
import {
  AitPlanCaseSchema,
  AitRankingCaseSchema,
  evaluateAitPlan,
  evaluateAitRanking,
  percentile,
  planEntityKeys,
  retention,
  summarizeAitPlans,
  summarizeAitRanking,
} from './ait-plans-eval.js';

const plan = (items: Partial<ItineraryPlan['days'][number]['items'][number]>[]): ItineraryPlan =>
  ({
    title: 't',
    assumptions: [],
    openQuestions: [],
    days: [{ dayNumber: 1, items }],
  }) as unknown as ItineraryPlan;
const planCase = AitPlanCaseSchema.parse({
  id: 'p1',
  synthetic: false,
  tourRequestId: 1,
  mode: 'FROM_TEMPLATE',
  baseTourId: 5,
  referenceTourId: 9,
});

describe('BE-AIT-10 plans eval', () => {
  it('requires baseTourId for FROM_TEMPLATE and defaults the actor', () => {
    expect(AitPlanCaseSchema.safeParse({ ...planCase, baseTourId: undefined }).success).toBe(false);
    expect(planCase.actor).toBe('SALE-01');
  });
  it('maps plan items to entity keys and measures how much Sale kept', () => {
    const p = plan([
      { hotelId: 1, roomTypeId: 10 },
      { restaurantId: 2 },
      { attractionId: 3 },
      { restaurantId: 2 },
    ]);
    expect([...planEntityKeys(p)].sort()).toEqual(['ATTRACTION:3', 'HOTEL:1', 'RESTAURANT:2']);
    const kept = retention(p, [
      { type: 'HOTEL', id: 1 },
      { type: 'RESTAURANT', id: 2 },
      { type: 'RESTAURANT', id: 99 },
    ]);
    expect(kept).toEqual({ proposed: 3, kept: 2, ratio: 2 / 3 });
  });
  it('counts repair rounds from model calls and fails cases that still have hard errors', () => {
    const ok = evaluateAitPlan(
      planCase,
      { plan: plan([]), violations: [], modelCalls: 3, latencyMs: 10 },
      [],
    );
    expect(ok).toMatchObject({ repairRounds: 2, passedHardChecks: true });
    const bad = evaluateAitPlan(
      planCase,
      { plan: plan([]), violations: [{ code: 'MISSING_PRICE' }], modelCalls: 3, latencyMs: 10 },
      [],
    );
    expect(bad).toMatchObject({ passedHardChecks: false, violationCodes: ['MISSING_PRICE'] });
  });
  it('summarizes against §10.2 targets; errors count as failures; corpus needs 10 real cases per mode', () => {
    const good = evaluateAitPlan(
      planCase,
      { plan: plan([{ restaurantId: 2 }]), violations: [], modelCalls: 1, latencyMs: 1000 },
      [{ type: 'RESTAURANT', id: 2 }],
    );
    const summary = summarizeAitPlans([
      good,
      { id: 'x', synthetic: false, mode: 'FROM_CUSTOMER', error: 'boom' },
    ]);
    expect(summary).toMatchObject({
      cases: 2,
      errors: 1,
      noHardErrorRate: 0.5,
      meanRetention: 1,
      qualityPassed: false,
    });
    expect(summary.corpusReady).toBe(false);
    expect(summarizeAitPlans([good]).qualityPassed).toBe(true);
  });
  it('needs 10 real cases in each of the three modes, COMPOSE included (§10.2)', () => {
    const good = evaluateAitPlan(
      planCase,
      { plan: plan([{ restaurantId: 2 }]), violations: [], modelCalls: 1, latencyMs: 1000 },
      [{ type: 'RESTAURANT', id: 2 }],
    );
    const real = (mode: 'FROM_CUSTOMER' | 'FROM_TEMPLATE' | 'COMPOSE') =>
      Array.from({ length: 10 }, () => ({ ...good, synthetic: false, mode }));
    const two = [...real('FROM_CUSTOMER'), ...real('FROM_TEMPLATE')];
    expect(summarizeAitPlans(two).corpusReady).toBe(false);
    const all = summarizeAitPlans([...two, ...real('COMPOSE')]);
    expect(all.realCases).toEqual({ FROM_CUSTOMER: 10, FROM_TEMPLATE: 10, COMPOSE: 10 });
    expect(all.corpusReady).toBe(true);
  });
  it('computes nearest-rank p95', () => {
    expect(percentile([5, 1, 3, 2, 4], 0.95)).toBe(5);
    expect(
      percentile(
        Array.from({ length: 20 }, (_, i) => i + 1),
        0.95,
      ),
    ).toBe(19);
    expect(percentile([], 0.95)).toBe(0);
  });
});

describe('BE-AIT-10 ranking eval', () => {
  const c = AitRankingCaseSchema.parse({ id: 'r1', synthetic: false, tourRequestId: 1, chosenTourId: 7 });
  it('reports the rank of the tour Sale chose', () => {
    expect(
      evaluateAitRanking(c, { tourIds: [3, 7, 9], latencyMs: 5, fitConfidence: 'STRONG' }),
    ).toMatchObject({
      rank: 2,
      top3: true,
    });
    expect(evaluateAitRanking(c, { tourIds: [1, 2, 3, 7], latencyMs: 5, fitConfidence: null }).top3).toBe(
      false,
    );
    expect(evaluateAitRanking(c, { tourIds: [], latencyMs: 5, fitConfidence: null }).rank).toBeNull();
  });
  it('needs 20 real STRONG-market cases before the corpus counts', () => {
    const hit = evaluateAitRanking(c, { tourIds: [7], latencyMs: 5, fitConfidence: 'STRONG' });
    const summary = summarizeAitRanking([hit, hit, hit, { id: 'e', synthetic: false, error: 'x' }]);
    expect(summary).toMatchObject({
      top3Rate: 0.75,
      qualityPassed: true,
      realStrongCases: 3,
      corpusReady: false,
    });
  });
});
