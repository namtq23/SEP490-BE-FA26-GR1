import { describe, expect, it, vi } from 'vitest';
import { estimateCandidates } from './suggestion-estimates.js';

describe('estimateCandidates', () => {
  const baseReq = {
    partnerAgentId: 1,
    marketSegmentId: 2,
    startDate: '2026-05-01',
    adultCount: 2,
    childCount: 1,
  };

  it('báo lỗi "Thiếu ngày đi" cho mọi tour khi startDate null, không gọi estimator', async () => {
    const estimator = { estimate: vi.fn() };
    const out = await estimateCandidates(estimator, 10, { ...baseReq, startDate: null }, [1, 2]);
    expect(out.get(1)).toEqual({ estimate: null, error: 'Thiếu ngày đi' });
    expect(out.get(2)).toEqual({ estimate: null, error: 'Thiếu ngày đi' });
    expect(estimator.estimate).not.toHaveBeenCalled();
  });

  it('báo lỗi "Thiếu phân khúc thị trường" khi marketSegmentId null nhưng đã có ngày đi', async () => {
    const estimator = { estimate: vi.fn() };
    const out = await estimateCandidates(estimator, 10, { ...baseReq, marketSegmentId: null }, [1]);
    expect(out.get(1)).toEqual({ estimate: null, error: 'Thiếu phân khúc thị trường' });
    expect(estimator.estimate).not.toHaveBeenCalled();
  });

  it('gọi estimator.estimate cho từng tourId với adultCount/childCount mặc định 0 khi null', async () => {
    const estimate = { pricePerPerson: 100, currency: 'USD', paying: 2, foc: 0, missingPriceCount: 0 };
    const estimator = { estimate: vi.fn().mockResolvedValue(estimate) };
    const out = await estimateCandidates(
      estimator,
      10,
      { ...baseReq, adultCount: null, childCount: null },
      [5, 6],
    );
    expect(estimator.estimate).toHaveBeenCalledTimes(2);
    expect(estimator.estimate).toHaveBeenNthCalledWith(1, 10, {
      tourId: 5,
      partnerAgentId: 1,
      marketSegmentId: 2,
      startDate: '2026-05-01',
      adultCount: 0,
      childCount: 0,
    });
    expect(out.get(5)).toBe(estimate);
    expect(out.get(6)).toBe(estimate);
  });

  it('trả Map rỗng khi tourIds rỗng', async () => {
    const estimator = { estimate: vi.fn() };
    const out = await estimateCandidates(estimator, 10, baseReq, []);
    expect(out.size).toBe(0);
    expect(estimator.estimate).not.toHaveBeenCalled();
  });
});
