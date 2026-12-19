import { describe, expect, it } from 'vitest';
import { dietaryFromText, dietaryNotices, preferDietaryDining } from './planning-dietary.js';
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
    c(5, 'DINING', 19, ['VEGETARIAN_OK', 'HALAL']),
  ];
  it('keeps only restaurants confirmed for the diet, in every area; other kinds stay', () => {
    expect(preferDietaryDining(list, ['VEGETARIAN_OK']).map((x) => x.id)).toEqual([1, 4, 5]);
  });
  it('needs every requested tag', () => {
    expect(preferDietaryDining(list, ['VEGETARIAN_OK', 'HALAL']).map((x) => x.id)).toEqual([4, 5]);
  });
  it('changes nothing without a dietary need', () => {
    expect(preferDietaryDining(list, [])).toEqual(list);
  });
});

describe('dietaryNotices', () => {
  const areas = [
    { id: 1, name: 'Hà Nội' },
    { id: 17, name: 'Quảng Ninh' },
  ];
  it('names each area with no restaurant serving the diet, in Vietnamese', () => {
    const notices = dietaryNotices(
      areas,
      [c(1, 'DINING', 1, ['VEGETARIAN_OK']), c(3, 'DINING', 17)],
      ['VEGETARIAN_OK'],
    );
    expect(notices).toHaveLength(1);
    expect(notices[0]).toMatchObject({ code: 'DIETARY_UNAVAILABLE' });
    expect(notices[0]!.message).toMatch(/^Quảng Ninh: chưa có nhà hàng nào được xác nhận phục vụ ăn chay/);
  });
  it('says nothing without a dietary need', () => {
    expect(dietaryNotices(areas, [], [])).toEqual([]);
  });
});

describe('dietaryFromText', () => {
  it('reads a clearly stated diet from the free-text requirements', () => {
    expect(dietaryFromText('Đoàn hưu trí. 3 khách ăn chay. Muốn ngủ 1 đêm du thuyền')).toEqual([
      'VEGETARIAN_OK',
    ]);
    expect(dietaryFromText('2 khách thuần chay, cả đoàn ăn Halal')).toEqual(['VEGAN_OK', 'HALAL']);
    expect(dietaryFromText('Khách không ăn chay, thích hải sản')).toEqual([]);
    expect(dietaryFromText('Thăm chùa Bái Đính, nhà hàng Chay Bồ Đề')).toEqual([]);
    expect(dietaryFromText(null)).toEqual([]);
  });
});
