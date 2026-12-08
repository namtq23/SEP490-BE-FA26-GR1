import { describe, expect, it, vi } from 'vitest';
import { composeFrame, frameSlots } from './planning-compose.js';
import { composeHints } from './planning-hints.js';

describe('composeFrame (BE-AIT-11 §9.2)', () => {
  it('keeps request order and splits days in proportion to template days per area', () => {
    // Trung bình 1 / 1 / 2 ngày → 6 ngày: mỗi nơi 1, dư 3 chia 0,75 / 0,75 / 1,5 → phần nguyên 0/0/1, phần dư lớn nhất cho hai nơi đầu.
    const r = composeFrame(
      [10, 20, 30],
      new Map([
        [10, 1],
        [20, 1],
        [30, 2],
      ]),
      6,
    );
    expect(r.dayAreas).toEqual([10, 10, 20, 20, 30, 30]);
    expect(r.dropped).toEqual([]);
  });
  it('counts an area without template days as 1 and gives ties to the earlier area', () => {
    expect(composeFrame([1, 2], new Map(), 3).dayAreas).toEqual([1, 1, 2]);
  });
  it('keeps the first areas when there are fewer days than areas', () => {
    expect(composeFrame([1, 2, 3], new Map(), 2)).toEqual({ dayAreas: [1, 2], dropped: [3] });
  });
  it('groups consecutive days of one area into slots', () => {
    expect(frameSlots([1, 1, 2, 1])).toEqual([
      { areaId: 1, days: [1, 2] },
      { areaId: 2, days: [3] },
      { areaId: 1, days: [4] },
    ]);
  });
});

describe('composeHints (BE-AIT-11 §9.6)', () => {
  const hit = (sourceId: number, dayNumber: number, cosine: number) => ({
    id: sourceId * 10 + dayNumber,
    sourceType: 'TOUR_DAY',
    sourceId,
    chunkNo: dayNumber - 1,
    title: 't',
    content: `Tour ${sourceId} ngày ${dayNumber}`,
    metadata: { dayNumber, driveHours: 2, hotelId: sourceId, restaurantIds: [], attractionIds: [] },
    score: 0.1,
    cosine,
  });
  it('filters TOUR_DAY by slot area and re-ranks by market fit, top 3 per slot', async () => {
    const search = vi.fn(async (_input: object) => [hit(1, 1, 0.72), hit(2, 1, 0.7), hit(3, 2, 0.7), hit(4, 1, 0.6)]);
    const dayFit = vi.fn(async (entities: { id: number }[]) => ({
      marketFit: entities[0]!.id === 2 ? 1 : entities[0]!.id === 1 ? -1 : 0,
    }));
    const out = await composeHints(
      { knowledge: { search }, dayFit },
      {
        rules: { expectedAreas: [{ areaId: 10 }, { areaId: 10 }, { areaId: 20 }] },
        areas: [
          { id: 10, name: 'Hà Nội', ref: 'K10' },
          { id: 20, name: 'Sa Pa', ref: 'K20' },
        ],
      } as never,
      { id: 7, requirements: null },
      3,
    );
    expect(search).toHaveBeenCalledTimes(2);
    expect(search.mock.calls[0]![0]).toMatchObject({
      sourceTypes: ['TOUR_DAY'],
      metadata: { areaIds: [10] },
    });
    expect(out[0]).toMatchObject({ areaRef: 'K10', days: [1, 2] });
    // Ngày của tour 2 lên đầu nhờ marketFit của KS trong ngày; ngày tour 1 (−1) rơi khỏi top 3.
    expect(out[0]!.examples.map((e) => e.tourId)).toEqual([2, 3, 4]);
    expect(dayFit).toHaveBeenCalledWith([{ type: 'HOTEL', id: 2, weight: 1 }]);
  });
});
