import { describe, expect, it } from 'vitest';
import { EvisaProfile, EvisaProfileRecord } from './evisa-profile.schemas.js';
import { evisaMissingFields } from './evisa-profile.service.js';
import { GuestEditInput, GuestInput, GuestRecord } from './group-operations.schemas.js';

const paths = (r: { success: boolean; error?: { issues: { path: PropertyKey[] }[] } }) =>
  r.success ? [] : r.error!.issues.map((i) => String(i.path[0]));

describe('Luật e-visa cho dữ liệu ghi mới (#135, khớp FE evisa-schema.ts)', () => {
  it('chặn tên không phải Latin in hoa, số hộ chiếu, điện thoại, quốc tịch trước sai định dạng', () => {
    const r = EvisaProfile.safeParse({
      surname: 'Triệu',
      givenNames: '张伟',
      passportNumber: 'E-12',
      contactPhone: 'gọi zalo',
      previousNationality: 'Hà Nội',
    });
    expect(paths(r)).toEqual([
      'surname',
      'givenNames',
      'passportNumber',
      'contactPhone',
      'previousNationality',
    ]);
    expect(
      EvisaProfile.safeParse({ surname: 'ZHANG', givenNames: "WEI O'NEIL-LI", passportNumber: 'E12345678' })
        .success,
    ).toBe(true);
  });
  it('e-visa tối đa 90 ngày, hộ chiếu còn hạn 6 tháng từ ngày nhập cảnh', () => {
    expect(
      paths(EvisaProfile.safeParse({ visaValidFrom: '2026-12-01', visaValidUntil: '2027-03-01' })),
    ).toEqual(['visaValidUntil']);
    expect(
      EvisaProfile.safeParse({ visaValidFrom: '2026-12-01', visaValidUntil: '2027-02-28' }).success,
    ).toBe(true);
    const trip = { entryDate: '2026-12-25', exitDate: '2026-12-27' };
    expect(paths(EvisaProfile.safeParse({ ...trip, passportExpiresOn: '2027-06-24' }))).toEqual([
      'passportExpiresOn',
    ]);
    expect(EvisaProfile.safeParse({ ...trip, passportExpiresOn: '2027-06-25' }).success).toBe(true);
  });
  it('khách ghi mới: họ tên Latin, quốc tịch mã ISO (chữ thường được viết hoa)', () => {
    expect(GuestInput.parse({ fullName: 'ZHANG WEI', nationality: 'cn' }).nationality).toBe('CN');
    expect(GuestInput.safeParse({ fullName: 'Triệu Quang Nam', nationality: 'CN' }).success).toBe(false);
    expect(GuestInput.safeParse({ fullName: 'ZHANG WEI', nationality: 'CHN' }).success).toBe(false);
    expect(GuestInput.safeParse({ fullName: 'ZHANG WEI', nationality: '' }).success).toBe(true);
  });
});

describe('Dữ liệu đã lưu trước luật mới vẫn dùng được', () => {
  const legacy = {
    fullName: 'Trieu Quang Nam',
    nationality: 'Hà Nội',
    profile: { surname: 'Triệu', passportNumber: 'X', contactPhone: 'zalo' },
  };
  it('đọc lại / so bản trước bằng luật cũ — sửa được khách cũ', () => {
    expect(GuestRecord.safeParse(legacy).success).toBe(true);
    expect(EvisaProfileRecord.safeParse(legacy.profile).success).toBe(true);
    const edit = GuestEditInput.safeParse({
      ...legacy,
      fullName: 'TRIEU QUANG NAM',
      nationality: 'CN',
      profile: {},
      previous: legacy,
    });
    expect(edit.success).toBe(true);
  });
  it('báo mục cần sửa thay vì im lặng, nên không thể đánh dấu "Đủ hồ sơ"', () => {
    const missing = evisaMissingFields(legacy);
    expect(missing).toEqual(
      expect.arrayContaining([
        'Họ tên phải là chữ Latin in hoa không dấu',
        'Quốc tịch phải chọn lại theo mã quốc gia ISO',
        'Số hộ chiếu gồm 6–12 chữ in hoa hoặc số, không dấu cách',
        'Ảnh chân dung',
      ]),
    );
  });
});
