import { describe, expect, it } from 'vitest';
import { questionDate } from './ask-date.js';

describe('questionDate', () => {
  it('không ghi năm + có ngày đi → lần gần nhất của ngày–tháng tính từ ngày đi', () => {
    expect(questionDate('2026-12-24', false, '2027-04-20')).toBe('2027-12-24');
    expect(questionDate('2027-03-01', false, '2027-04-20')).toBe('2028-03-01');
    expect(questionDate('2026-04-20', false, '2027-04-20')).toBe('2027-04-20');
  });

  it('có năm, không có ngày đi, hoặc ngày không hợp lệ → giữ / null', () => {
    expect(questionDate('2026-12-24', true, '2027-04-20')).toBe('2026-12-24');
    expect(questionDate('2026-12-24', false, null)).toBe('2026-12-24');
    expect(questionDate('không rõ', false, '2027-04-20')).toBeNull();
    expect(questionDate(null, false, '2027-04-20')).toBeNull();
  });

  it('29/02 → năm nhuận kế tiếp tính từ ngày đi', () => {
    expect(questionDate('2028-02-29', false, '2027-04-20')).toBe('2028-02-29');
    expect(questionDate('2028-02-29', false, '2028-03-01')).toBe('2032-02-29');
  });
});
