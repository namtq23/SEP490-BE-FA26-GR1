import { describe, expect, it } from 'vitest';
import { pickReasons } from './suggestion-reasons.js';
import { describeRequest, requestDuration, tourFacts } from './suggestion-text.js';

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

  it('tính sẵn khác biệt tỉnh / số ngày / hạng KS để model không tự so sai', () => {
    const names: Record<number, string> = { 34: 'An Giang', 5: 'TP. Hồ Chí Minh', 1: 'Hà Nội' };
    const name = (id: number) => names[id]!;
    const asked = { areaIds: [34], durationDays: 5, stars: 5 };
    expect(tourFacts(asked, { areaIds: [34], durationDays: 5, hotelStars: [3] }, name)).toBe(
      [
        '- Tỉnh trùng yêu cầu: An Giang',
        '- Tỉnh yêu cầu mà tour thiếu: không có',
        '- Tỉnh tour có thêm: không có',
        '- Số ngày: tour 5 ngày 4 đêm, khớp yêu cầu',
        '- Hạng KS: tour 3★, yêu cầu 5★',
      ].join('\n'),
    );
    const mixed = tourFacts(
      { areaIds: [34, 1], durationDays: 5, stars: null },
      { areaIds: [5, 34], durationDays: 4, hotelStars: [] },
      name,
    );
    expect(mixed).toContain('- Tỉnh yêu cầu mà tour thiếu: Hà Nội');
    expect(mixed).toContain('- Tỉnh tour có thêm: TP. Hồ Chí Minh');
    expect(mixed).toContain('thiếu 1 ngày so với yêu cầu 5 ngày');
    expect(mixed).toContain('- Hạng KS: tour chưa rõ, yêu cầu không nêu');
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
