import { describe, expect, it } from 'vitest';
import { preferDietaryDining } from './planning-dietary.js';
import type { PlanCandidate } from './planning.types.js';

const c = (id: number, kind: PlanCandidate['kind'], areaId: number, tags: string[] = []): PlanCandidate => ({
  ref: '',
  kind,
  id,
  targetId: id,
  name: `S${id}`,
  aliases: [],
  areaId,
  stars: null,
  tags,
  suggestedTags: [],
  validDays: [],
  prefScore: 0,
  popularity: 0,
  hours: null,
  origin: null,
  destination: null,
  vehicleTypeId: null,
  minimumGuests: null,
});

describe('preferDietaryDining', () => {
  const list = [
    c(1, 'DINING', 1, ['VEGETARIAN_OK']),
    c(2, 'DINING', 1),
    c(3, 'DINING', 17),
    c(4, 'ACCOMMODATION', 1),
    c(5, 'DINING', 19, ['VEGETARIAN_OK', 'HALAL_OK']),
  ];
  it('keeps only compliant restaurants in an area that has one; other kinds stay', () => {
    expect(preferDietaryDining(list, ['VEGETARIAN_OK']).map((x) => x.id)).toEqual([1, 3, 4, 5]);
  });
  it('keeps every restaurant of an area with no compliant one, so the DIETARY error still shows', () => {
    expect(preferDietaryDining(list, ['VEGETARIAN_OK']).some((x) => x.id === 3)).toBe(true);
  });
  it('needs every requested tag', () => {
    expect(preferDietaryDining(list, ['VEGETARIAN_OK', 'HALAL_OK']).map((x) => x.id)).toEqual([
      1, 2, 3, 4, 5,
    ]);
  });
  it('changes nothing without a dietary need', () => {
    expect(preferDietaryDining(list, [])).toEqual(list);
  });
});
