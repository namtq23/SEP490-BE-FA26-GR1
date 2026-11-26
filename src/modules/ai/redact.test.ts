import { describe, expect, it } from 'vitest';
import { redact } from './redact.js';

describe('redact', () => {
  it('masks email, phone and passport, and restores them', () => {
    const src = 'Liên hệ anna.lee@happy.com.tw, ĐT +886 912 345 678, hộ chiếu C1234567.';
    const r = redact(src);
    expect(r.text).toBe('Liên hệ [EMAIL_1], ĐT [PHONE_1], hộ chiếu [PASSPORT_1].');
    expect(r.restore(r.text)).toBe(src);
  });

  it('keeps dates, budgets and guest counts that look numeric', () => {
    const src = '30 khách + 2 HDV, 20–23/01/2027, ngân sách 180 USD/khách, tổng 5400000 VND';
    expect(redact(src).text).toBe(src);
  });

  it('masks birth dates only after a keyword', () => {
    const r = redact('Ngày sinh: 12/05/1980. Đi ngày 12/05/2027. 出生日期 1975年3月2日');
    expect(r.text).toBe('Ngày sinh: [DOB_1]. Đi ngày 12/05/2027. 出生日期 [DOB_2]');
  });

  it('masks passport numbers after a keyword even without a letter prefix', () => {
    expect(redact('護照號碼: 312345678').text).toBe('護照號碼: [PASSPORT_1]');
  });

  it('masks guest names from the group list, case-insensitively', () => {
    const r = redact('Khách NGUYEN VAN AN và Lee Min-ho ăn chay', { names: ['Nguyen Van An', 'Lee Min-ho'] });
    expect(r.text).toBe('Khách [NAME_1] và [NAME_2] ăn chay');
    expect(r.restore('[NAME_2] cần suất chay')).toBe('Lee Min-ho cần suất chay');
  });

  it('reuses the same label for a repeated value', () => {
    const r = redact('a@b.co rồi lại a@b.co');
    expect(r.text).toBe('[EMAIL_1] rồi lại [EMAIL_1]');
  });
});
