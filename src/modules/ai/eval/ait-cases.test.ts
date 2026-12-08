import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { caseCodes, draftPlanCases, draftRankingCases, resolveCaseCodes } from './ait-cases.js';
import { AitOpinionCaseSchema } from './ait-eval.js';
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

describe('case codes (stable across databases)', () => {
  const raw = [
    { id: 'p', tourRequestCode: 'R-1', baseTourCode: 'T-A', referenceTourCode: 'T-A', mode: 'FROM_TEMPLATE' },
    { id: 'q', tourRequestId: 5, chosenTourCode: 'T-B' },
  ];
  it('collects request and tour codes, then swaps them for ids', () => {
    expect(caseCodes(raw)).toEqual({ requests: ['R-1'], tours: ['T-A', 'T-B'] });
    const ids = {
      requests: new Map([['R-1', 11]]),
      tours: new Map([
        ['T-A', 21],
        ['T-B', 22],
      ]),
    };
    expect(resolveCaseCodes(raw, ids)).toEqual([
      { id: 'p', tourRequestId: 11, baseTourId: 21, referenceTourId: 21, mode: 'FROM_TEMPLATE' },
      { id: 'q', tourRequestId: 5, chosenTourId: 22 },
    ]);
  });
  it('fails clearly when a code is missing from the database', () => {
    expect(() => resolveCaseCodes(raw, { requests: new Map(), tours: new Map() })).toThrow(/R-1/);
  });
  it('checked-in case files match their schemas', () => {
    const dir = (set: string) => `test/ai-eval/ait/${set}`;
    const read = (set: string) =>
      readdirSync(dir(set))
        .filter((f) => f.endsWith('.json'))
        .flatMap((f) => JSON.parse(readFileSync(`${dir(set)}/${f}`, 'utf8')) as unknown[]);
    expect(AitOpinionCaseSchema.array().safeParse(read('opinions')).success).toBe(true);
    const fakeIds = (codes: string[]) => new Map(codes.map((c, i) => [c, i + 1]));
    for (const [set, schema] of [
      ['plans', AitPlanCaseSchema],
      ['ranking', AitRankingCaseSchema],
    ] as const) {
      const rows = read(set);
      const codes = caseCodes(rows);
      const parsed = schema
        .array()
        .safeParse(
          resolveCaseCodes(rows, { requests: fakeIds(codes.requests), tours: fakeIds(codes.tours) }),
        );
      expect(parsed.success).toBe(true);
    }
  });
});
