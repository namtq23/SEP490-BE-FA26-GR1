import { describe, expect, it } from 'vitest';
import { assertUniqueGuests, identityKey } from './guest-unique.js';

const row = (
  fullName: string,
  profile: Partial<{
    passportNumber: string;
    dateOfBirth: string;
    portraitDocumentId: number | null;
    passportDocumentId: number | null;
  }> = {},
  nationality = 'CN',
) => ({
  fullName,
  nationality,
  profile: {
    passportNumber: '',
    dateOfBirth: '',
    portraitDocumentId: null,
    passportDocumentId: null,
    ...profile,
  },
});

describe('Khách duy nhất trong đoàn (#135, khớp FE evisa-unique.ts)', () => {
  const existing = [
    row('ZHANG WEI', { passportNumber: 'E12345678', passportDocumentId: 10 }),
    row('LI NA', { dateOfBirth: '1990-01-01' }),
  ];
  it('chặn trùng số hộ chiếu (không phân biệt hoa thường, khoảng trắng)', () => {
    expect(identityKey(row('A', { passportNumber: 'e 1234 5678' }))).toBe('p:E12345678');
    expect(() => assertUniqueGuests(existing, [row('WANG', { passportNumber: 'e12345678' })])).toThrow(
      'Số hộ chiếu',
    );
  });
  it('chưa có hộ chiếu: chặn trùng họ tên không dấu + quốc tịch + ngày sinh', () => {
    expect(() => assertUniqueGuests(existing, [row('Lí Na', { dateOfBirth: '1990-01-01' })])).toThrow(
      'Khách trùng',
    );
    expect(() => assertUniqueGuests(existing, [row('LI NA', { dateOfBirth: '1991-01-01' })])).not.toThrow();
  });
  it('một ảnh chỉ gắn cho một khách — cả khi tải lên hai lần (cùng SHA-256)', () => {
    expect(() => assertUniqueGuests(existing, [row('WANG', { portraitDocumentId: 10 })])).toThrow(
      'Ảnh hồ sơ',
    );
    const hashes = new Map([
      [10, 'abc'],
      [20, 'abc'],
    ]);
    expect(() => assertUniqueGuests(existing, [row('WANG', { passportDocumentId: 20 })], hashes)).toThrow(
      'Ảnh hồ sơ',
    );
    expect(() =>
      assertUniqueGuests(existing, [row('WANG', { passportDocumentId: 21 })], hashes),
    ).not.toThrow();
  });
  it('trùng nhau trong cùng lần nhập cũng bị chặn', () => {
    expect(() =>
      assertUniqueGuests(
        [],
        [row('A', { passportNumber: 'G10000000' }), row('B', { passportNumber: 'G10000000' })],
      ),
    ).toThrow('Số hộ chiếu');
  });
  it('khách cũ đã trùng sẵn với nhau không chặn việc thêm khách khác', () => {
    const legacy = [row('X', { passportNumber: 'P1234567' }), row('Y', { passportNumber: 'P1234567' })];
    expect(() => assertUniqueGuests(legacy, [row('Z', { passportNumber: 'P7654321' })])).not.toThrow();
  });
});
