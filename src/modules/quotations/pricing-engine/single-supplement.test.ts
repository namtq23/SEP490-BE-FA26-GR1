import { describe, expect, it } from 'vitest';
import { singleSupplementPerPax, type SupplementItem } from './single-supplement.js';

const hotel = (id: number, perNight: number | null, nights: number, over: Partial<SupplementItem> = {}) => ({
  id,
  serviceCategory: 'ACCOMMODATION',
  included: true,
  occurrenceCount: nights,
  perNight,
  ...over,
});

describe('singleSupplementPerPax (UC-Q05)', () => {
  it('cộng phụ thu các đêm rồi nhân (1 + markup)', () => {
    // 20 × 2 đêm + 30 × 1 đêm = 70; markup 10% → 77
    expect(singleSupplementPerPax([hotel(1, 20, 2), hotel(2, 30, 1)], null, 10)).toBe(77);
  });

  it('E1-06: nhiều chặng — 2 đêm × 20 + 1 đêm × 50 + 1 đêm × 25 = 115 cho một khách ở riêng', () => {
    expect(singleSupplementPerPax([hotel(1, 20, 2), hotel(2, 50, 1), hotel(3, 25, 1)], null, 0)).toBe(115);
  });

  it('không markup thì giữ nguyên, markup null coi như 0', () => {
    expect(singleSupplementPerPax([hotel(1, 25, 2)], null, null)).toBe(50);
    expect(singleSupplementPerPax([hotel(1, 25, 2)], null, 0)).toBe(50);
  });

  it('chỉ tính khách sạn thuộc phương án', () => {
    const items = [hotel(1, 20, 2), hotel(2, 100, 2)];
    expect(singleSupplementPerPax(items, new Set([1]), 0)).toBe(40);
    expect(singleSupplementPerPax(items, new Set([2]), 0)).toBe(200);
    expect(singleSupplementPerPax(items, new Set(), 0)).toBe(0);
  });

  it('bỏ qua dịch vụ không phải khách sạn, dòng không được cộng, ô giá không có phụ thu', () => {
    const items = [
      hotel(1, 20, 1),
      hotel(2, 50, 1, { serviceCategory: 'DINING' }),
      hotel(3, 50, 1, { included: false }),
      hotel(4, null, 3),
    ];
    expect(singleSupplementPerPax(items, null, 0)).toBe(20);
  });

  it('dòng khách sạn số đêm 0 vẫn tính tối thiểu 1 đêm', () => {
    expect(singleSupplementPerPax([hotel(1, 20, 0)], null, 0)).toBe(20);
  });

  it('làm tròn 2 chữ số', () => {
    expect(singleSupplementPerPax([hotel(1, 33.333333, 1)], null, 12)).toBe(37.33);
  });

  it('đổi số đêm hoặc khách sạn thì kết quả đổi theo', () => {
    expect(singleSupplementPerPax([hotel(1, 20, 2)], null, 0)).toBe(40);
    expect(singleSupplementPerPax([hotel(1, 20, 3)], null, 0)).toBe(60);
    expect(singleSupplementPerPax([hotel(9, 45, 2)], null, 0)).toBe(90);
  });
});
