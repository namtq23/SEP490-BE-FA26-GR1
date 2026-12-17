import { describe, expect, it } from 'vitest';
import { limitPlanCandidates } from './planning-candidate-limit.js';
import type { PlanKind } from './planning.types.js';

const c = (id: number, kind: PlanKind, areaId: number | null) => ({ id, kind, areaId });

describe('limitPlanCandidates', () => {
  it('keeps every vehicle route even when there are more than ten and the market dislikes them', () => {
    // Ranked list: routes come last because of a negative market preference.
    const ranked = [
      ...Array.from({ length: 5 }, (_, i) => c(i + 1, 'ATTRACTION', 1)),
      ...Array.from({ length: 14 }, (_, i) => c(100 + i, 'TRANSPORT', null)),
    ];
    const kept = limitPlanCandidates(ranked);
    expect(kept.filter((x) => x.kind === 'TRANSPORT')).toHaveLength(14);
    expect(kept.map((x) => x.id)).toContain(113);
  });

  it('caps hotels, restaurants and attractions per area', () => {
    const ranked = [
      ...Array.from({ length: 9 }, (_, i) => c(i + 1, 'ACCOMMODATION', 1)),
      ...Array.from({ length: 9 }, (_, i) => c(20 + i, 'ACCOMMODATION', 2)),
      ...Array.from({ length: 12 }, (_, i) => c(40 + i, 'DINING', 1)),
      ...Array.from({ length: 12 }, (_, i) => c(60 + i, 'ATTRACTION', 1)),
    ];
    const kept = limitPlanCandidates(ranked);
    const count = (kind: PlanKind, area: number) =>
      kept.filter((x) => x.kind === kind && x.areaId === area).length;
    expect(count('ACCOMMODATION', 1)).toBe(6);
    expect(count('ACCOMMODATION', 2)).toBe(6);
    expect(count('DINING', 1)).toBe(8);
    expect(count('ATTRACTION', 1)).toBe(10);
  });

  it('reserves room for routes inside the total limit and keeps the ranked order', () => {
    const ranked = [
      c(1, 'ATTRACTION', 1),
      c(2, 'TRANSPORT', null),
      c(3, 'ATTRACTION', 2),
      c(4, 'ATTRACTION', 3),
      c(5, 'TRANSPORT', null),
    ];
    expect(limitPlanCandidates(ranked, 3).map((x) => x.id)).toEqual([1, 2, 5]);
  });
});
