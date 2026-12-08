import { describe, it, expect } from 'vitest';
import {
  computePreferences,
  fitFromStats,
  type PreferenceOpinion,
  type PreferenceResponse,
} from './preferences.js';
import { normalizeNationality, marketForCountry } from './nationality-map.js';
import { ratingOpinions } from './rating-opinions.js';
const now = new Date('2026-12-07T00:00:00Z');
const config = { k: 2, halfLifeDays: 365, strongGroups: 3 };
function opinion(feedbackId: number, quotationId = 1, marketSegmentId = 1): PreferenceOpinion {
  return {
    feedbackId,
    quotationId,
    marketSegmentId,
    targetType: 'RESTAURANT',
    targetId: 7,
    aspect: 'FOOD_DIETARY',
    polarity: -1,
    intensity: 3,
    weight: 1,
    reviewStatus: 'AUTO',
    controllable: true,
    at: now,
  };
}
const responses = (opinions: PreferenceOpinion[]): PreferenceResponse[] =>
  opinions.map((o) => ({ id: o.feedbackId, quotationId: o.quotationId, marketSegmentId: o.marketSegmentId }));
describe('nationality normalization', () => {
  it.each(['India', 'Indian', 'Ấn Độ', '印度', 'IN', ' india ', 'INDIAN', 'ấn độ', 'ẤN ĐỘ', '印度人'])(
    '%s maps to IN',
    (s) => expect(normalizeNationality(s)).toBe('IN'),
  );
  it.each([
    ['China', 'CN'],
    ['Chinese', 'CN'],
    ['中国', 'CN'],
    ['中國', 'CN'],
    ['Taiwan', 'TW'],
    ['台灣', 'TW'],
    ['Korean', 'KR'],
    ['韓國', 'KR'],
    ['Việt Nam', 'VN'],
    ['越南', 'VN'],
    ['Japan', 'JP'],
    ['Hong Kong', 'HK'],
  ])('%s maps to %s', (s, c) => expect(normalizeNationality(s)).toBe(c));
  it('rejects unknown and uses dictionary then market fallback', () => {
    expect(normalizeNationality('unknown')).toBeNull();
    expect(normalizeNationality('Italia', [{ code: 'IT', name: 'Italia' }])).toBe('IT');
    expect(marketForCountry('IN', [{ id: 5, countries: ['IN'] }], 2)).toBe(5);
    expect(marketForCountry(null, [], 2)).toBe(2);
  });
});
describe('rating conversion', () => {
  it('divides total rating weight across targets', () => {
    const rows = ratingOpinions(1, 'MEAL', [
      { type: 'RESTAURANT', id: 7 },
      { type: 'RESTAURANT', id: 8 },
    ]);
    expect(rows).toHaveLength(2);
    expect(rows[0]).toMatchObject({ polarity: -1, intensity: 3, weight: 0.25 });
    expect(rows.reduce((s, r) => s + r.weight, 0)).toBe(0.5);
  });
  it('handles neutral and invalid ratings', () => {
    expect(ratingOpinions(3, 'OVERALL', [{ type: 'TOUR', id: 1 }])[0]?.polarity).toBe(0);
    expect(ratingOpinions(6, 'MEAL', [])).toEqual([]);
  });
});
describe('preferences statistics', () => {
  it('40 respondents in one trip are one weak observation', () => {
    const rows = Array.from({ length: 40 }, (_, i) => opinion(i));
    const stat = computePreferences(rows, responses(rows), config, now).find((s) => s.marketSegmentId === 1)!;
    expect(stat.groupCount).toBe(1);
    expect(stat.confidence).toBe('WEAK');
    expect(stat.score).toBe(-1);
  });
  it('three distinct recent trips establish strong evidence', () => {
    const rows = [opinion(1, 1), opinion(2, 2), opinion(3, 3)];
    const stat = computePreferences(rows, responses(rows), config, now).find((s) => s.marketSegmentId === 1)!;
    expect(stat.groupCount).toBe(3);
    expect(stat.effectiveN).toBe(3);
    expect(stat.confidence).toBe('STRONG');
  });
  it('decays one year old groups by half and ignores rejected/uncontrollable', () => {
    const old = { ...opinion(1), at: new Date(now.getTime() - 365 * 86400000) };
    const stat = computePreferences(
      [old, { ...opinion(2, 2), reviewStatus: 'REJECTED' }, { ...opinion(3, 3), controllable: false }],
      responses([old]),
      config,
      now,
    ).find((s) => s.marketSegmentId === 1)!;
    expect(stat.effectiveN).toBe(0.5);
    expect(stat.groupCount).toBe(1);
  });
  it('requires three respondents for each market in mixed groups', () => {
    const rows = [opinion(1), opinion(2, 1, 2), opinion(3, 1, 2), opinion(4, 1, 2)];
    const stats = computePreferences(rows, responses(rows), config, now);
    expect(stats.some((s) => s.marketSegmentId === 1)).toBe(false);
    expect(stats.some((s) => s.marketSegmentId === 2)).toBe(true);
  });
  it('removing the criticized restaurant removes its risk', () => {
    const rows = [opinion(1, 1), opinion(2, 2), opinion(3, 3)];
    const stats = computePreferences(rows, responses(rows), config, now);
    const before = fitFromStats(1, [{ type: 'RESTAURANT', id: 7, weight: 3 }], stats, 1);
    const after = fitFromStats(1, [{ type: 'RESTAURANT', id: 8, weight: 3 }], stats, 1);
    expect(before.risks).toHaveLength(1);
    expect(before.marketFit).toBe(-0.6);
    expect(after.risks).toEqual([]);
    expect(after.normalized).toBe(0.5);
  });
});

describe('BE-AIT-12 market affinity prior', () => {
  const stat = (marketSegmentId: number | null, score: number, confidence = 'STRONG') =>
    ({
      marketSegmentId,
      targetType: 'RESTAURANT',
      targetId: 7,
      aspect: 'FOOD_QUALITY',
      groupCount: 3,
      effectiveN: 3,
      mean: score,
      score,
      confidence,
      topFeedbackIds: [],
    }) as unknown as Parameters<typeof fitFromStats>[2][number];
  const restaurant = [{ type: 'RESTAURANT', id: 7, weight: 1 }];
  it('uses near markets (score × weight) before the all-market prior × 0.5', () => {
    const stats = [stat(2, 0.8), stat(null, -0.4)];
    // TW (1) has no data; HK (2) is near with weight 0.7 → entity level 0.56, marketFit 0.6 × 0.56.
    const near = fitFromStats(1, restaurant, stats, 1, -0.3, [{ marketSegmentId: 2, weight: 0.7 }]);
    expect(near.entityLevel).toBeCloseTo(0.56, 6);
    expect(near.marketFit).toBeCloseTo(0.336, 6);
    // Without affinity the global prior applies: −0.4 × 0.5.
    expect(fitFromStats(1, restaurant, stats, 1).entityLevel).toBeCloseTo(-0.2, 6);
  });
  it('averages several near markets, ignores WEAK ones and never overrides own data', () => {
    const stats = [stat(2, 0.8), stat(3, -0.6), stat(4, 1, 'WEAK'), stat(1, -0.5)];
    const affinities = [
      { marketSegmentId: 2, weight: 0.5 },
      { marketSegmentId: 3, weight: 1 },
      { marketSegmentId: 4, weight: 1 },
    ];
    expect(fitFromStats(9, restaurant, stats, 5, -0.3, affinities).entityLevel).toBeCloseTo(
      (0.5 * 0.8 + -0.6) / 2,
      6,
    );
    expect(fitFromStats(9, restaurant, stats, 1, -0.3, affinities).entityLevel).toBeCloseTo(-0.5, 6);
  });
});
