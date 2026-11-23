import { describe, expect, it } from 'vitest';
import { PriceEffectiveBodySchema } from './price-effective.schemas.js';

const ok = { priceIds: [1, 2], startDate: '2027-01-22' };

describe('PriceEffectiveBodySchema (UC-K01)', () => {
  it('có mặc định 1 đêm và 1 khách, phân khúc không bắt buộc', () => {
    expect(PriceEffectiveBodySchema.parse(ok)).toEqual({ ...ok, nights: 1, payingGuestCount: 1 });
  });

  it('nhận đủ ngữ cảnh đoàn', () => {
    const r = PriceEffectiveBodySchema.parse({ ...ok, nights: 2, marketSegmentId: 3, payingGuestCount: 31 });
    expect(r).toMatchObject({ nights: 2, marketSegmentId: 3, payingGuestCount: 31 });
  });

  it.each([
    ['không có ô giá', { ...ok, priceIds: [] }],
    ['quá 100 ô giá', { ...ok, priceIds: Array.from({ length: 101 }, (_, i) => i + 1) }],
    ['id không dương', { ...ok, priceIds: [0] }],
    ['ngày sai định dạng', { ...ok, startDate: '22/01/2027' }],
    ['số đêm 0', { ...ok, nights: 0 }],
    ['số đêm quá lớn', { ...ok, nights: 61 }],
    ['số khách 0', { ...ok, payingGuestCount: 0 }],
  ])('từ chối: %s', (_name, body) => {
    expect(PriceEffectiveBodySchema.safeParse(body).success).toBe(false);
  });
});
