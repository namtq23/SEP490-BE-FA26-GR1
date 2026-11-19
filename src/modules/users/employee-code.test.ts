import { describe, expect, it } from 'vitest';
import { nextEmployeeCodeFrom } from './employee-code.js';

describe('mã nhân viên BBK-0001', () => {
  it('bắt đầu từ BBK-0001 khi chưa có mã theo quy tắc', () => {
    expect(nextEmployeeCodeFrom([])).toBe('BBK-0001');
    expect(nextEmployeeCodeFrom(['QT-ADMIN', 'SALE-01', 'NVG-MWF1R9Y34864', 'NV016'])).toBe('BBK-0001');
  });
  it('lấy số lớn nhất + 1, bỏ qua mã cũ và mã sai mẫu', () => {
    expect(nextEmployeeCodeFrom(['BBK-0001', 'BBK-0009', 'BBK-12X', 'SALE-01'])).toBe('BBK-0010');
    expect(nextEmployeeCodeFrom(['BBK-9999'])).toBe('BBK-10000');
  });
});
