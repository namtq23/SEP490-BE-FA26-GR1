import { describe, expect, it } from 'vitest';
import { pickReasons } from './suggestion-reasons.js';
import { describeRequest, requestDuration } from './suggestion-text.js';

describe('suggestion text', () => {
  it('derives the trip length from nights or dates', () => {
    expect(requestDuration({ nights: 3, startDate: null, endDate: null })).toBe(4);
    expect(requestDuration({ nights: null, startDate: '2027-01-20', endDate: '2027-01-23' })).toBe(4);
    expect(requestDuration({ nights: null, startDate: '2027-01-20', endDate: null })).toBeNull();
  });

  it('describes the request without budget and with personal data masked', () => {
    const text = describeRequest({
      durationDays: 4,
      areaNames: ['Hà Nội', 'Quảng Ninh'],
      stars: 4,
      marketName: 'Đài Loan',
      guests: 30,
      requirements: '3 khách ăn chay. Liên hệ lee@happy.tw',
      otherRequests: ['Muốn đi thuyền đêm'],
    });
    expect(text).toBe(
      '4 ngày 3 đêm · khu vực Hà Nội, Quảng Ninh · KS 4★ · khách thị trường Đài Loan · 30 khách\n' +
        'Yêu cầu: 3 khách ăn chay. Liên hệ [EMAIL_1] Muốn đi thuyền đêm',
    );
  });

  it('keeps only reasons for the tours that were sent, once each', () => {
    const out = pickReasons(
      {
        candidates: [
          { tourId: 1, reason: ' Đúng khu vực ', differences: [' Thiếu bữa chay ', ''] },
          { tourId: 1, reason: 'trùng', differences: [] },
          { tourId: 99, reason: 'bịa', differences: [] },
        ],
      },
      [1, 2],
    );
    expect([...out]).toEqual([[1, { reason: 'Đúng khu vực', differences: ['Thiếu bữa chay'] }]]);
  });
});
