import { describe, it, expect } from 'vitest';
import { summarizeAitOpinions } from './ait-eval.js';

describe('AIT evaluation evidence', () => {
  it('does not accept an empty or synthetic corpus as real validation', () => {
    expect(summarizeAitOpinions([])).toMatchObject({ qualityPassed: false, corpusReady: false });
    const summary = summarizeAitOpinions([
      {
        id: 'smoke',
        synthetic: true,
        total: 1,
        aspects: 1,
        polarities: 1,
        entities: 1,
        entityTotal: 1,
        wrongEntities: 0,
        predicted: 1,
        latencyMs: 1,
      },
    ]);
    expect(summary).toMatchObject({ qualityPassed: true, corpusReady: false, realCases: 0 });
  });
  it('counts ungrounded target assignments against the quality threshold', () => {
    expect(
      summarizeAitOpinions([
        {
          id: 'bad',
          synthetic: false,
          total: 1,
          aspects: 1,
          polarities: 1,
          entities: 0,
          entityTotal: 1,
          wrongEntities: 1,
          predicted: 1,
          latencyMs: 1,
        },
      ]).qualityPassed,
    ).toBe(false);
  });
});
