import { describe, expect, it } from 'vitest';
import { knownProvince } from './known-places.js';

describe('địa danh quen thuộc → tỉnh (34 tỉnh sau sáp nhập)', () => {
  it('nhận tên Trung phồn/giản, Hàn, Anh, Việt không dấu', () => {
    expect(knownProvince('河內')).toBe('Hà Nội');
    expect(knownProvince('高雄(河內')).toBe('Hà Nội');
    expect(knownProvince('下龍灣')).toBe('Quảng Ninh');
    expect(knownProvince('沙壩SAPA')).toBe('Lào Cai');
    expect(knownProvince('番西邦峰')).toBe('Lào Cai');
    expect(knownProvince('三島國家公園')).toBe('Phú Thọ');
    expect(knownProvince('會安古鎮')).toBe('Đà Nẵng');
    expect(knownProvince('富国岛')).toBe('An Giang');
    expect(knownProvince('하롱베이')).toBe('Quảng Ninh');
    expect(knownProvince('Sa Pa town')).toBe('Lào Cai');
    expect(knownProvince('Hoi An ancient town')).toBe('Đà Nẵng');
    expect(knownProvince('胡志明市')).toBe('TP. Hồ Chí Minh');
  });

  it('tên mơ hồ hoặc không biết → để model/so tên quyết định', () => {
    expect(knownProvince('胡志明陵寢')).toBeUndefined(); // Lăng Bác (Hà Nội), không phải TP.HCM
    expect(knownProvince('高雄')).toBeUndefined();
    expect(knownProvince('Hue')).toBe('Huế');
    expect(knownProvince('Huenam')).toBeUndefined(); // chữ Latin phải khớp nguyên từ
  });
});
