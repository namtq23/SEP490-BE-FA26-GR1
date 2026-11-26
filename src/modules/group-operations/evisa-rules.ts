import countries from '../catalog/countries.json' with { type: 'json' };

/*
 * Luật định dạng hồ sơ e-visa cho dữ liệu GHI MỚI — khớp FE `features/group-operations/evisa-schema.ts`.
 * Dữ liệu đã lưu trước đây không bị kiểm lại bằng các luật này (xem `EvisaProfileRecord`, `GuestRecord`)
 * để hồ sơ cũ vẫn mở, sửa và so sánh được; luật chỉ chặn khi lưu.
 */
export const LATIN_NAME = /^[A-Z][A-Z' -]*$/;
export const PASSPORT_NO = /^[A-Z0-9]{6,12}$/;
export const PHONE = /^\+?[0-9][0-9 ().-]{5,19}$/;
const COUNTRY_CODES = new Set(countries.map((c) => c.code));
export const isCountryCode = (code: string) => COUNTRY_CODES.has(code);

export type Check = (invalid: boolean, path: string, message: string) => void;
interface Fields {
  surname: string;
  givenNames: string;
  passportNumber: string;
  previousNationality: string;
  contactPhone: string;
  emergencyPhone: string;
  employerPhone: string;
  vietnamPhone: string;
  hostPhone: string;
  dateOfBirth: string;
  passportExpiresOn: string;
  visaValidFrom: string;
  visaValidUntil: string;
  entryDate: string;
  exitDate: string;
}
const day = (iso: string) => Date.parse(`${iso}T00:00:00Z`) / 86_400_000;
function addMonths(iso: string, months: number) {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCMonth(d.getUTCMonth() + months);
  return d.toISOString().slice(0, 10);
}

export function evisaFormatRules(v: Fields, check: Check, today = new Date().toISOString().slice(0, 10)) {
  for (const key of ['surname', 'givenNames'] as const)
    check(
      !!v[key] && !LATIN_NAME.test(v[key]),
      key,
      'Chỉ chữ Latin in hoa không dấu (A–Z), dấu cách, gạch nối',
    );
  check(
    !!v.passportNumber && !PASSPORT_NO.test(v.passportNumber),
    'passportNumber',
    'Số hộ chiếu gồm 6–12 chữ in hoa hoặc số, không dấu cách',
  );
  for (const key of ['contactPhone', 'emergencyPhone', 'employerPhone', 'vietnamPhone', 'hostPhone'] as const)
    check(
      !!v[key] && !PHONE.test(v[key]),
      key,
      'Số điện thoại chỉ gồm số, dấu +, khoảng trắng, ngoặc, gạch (7–20 ký tự)',
    );
  check(
    !!v.previousNationality && !isCountryCode(v.previousNationality),
    'previousNationality',
    'Quốc tịch trước đây phải là mã quốc gia ISO, vd CN',
  );
  check(
    !!v.dateOfBirth && v.dateOfBirth <= today && day(today) - day(v.dateOfBirth) > 120 * 366,
    'dateOfBirth',
    'Ngày sinh không hợp lệ (quá 120 tuổi)',
  );
  check(
    !!v.visaValidFrom && !!v.visaValidUntil && day(v.visaValidUntil) - day(v.visaValidFrom) + 1 > 90,
    'visaValidUntil',
    'E-visa có hiệu lực tối đa 90 ngày',
  );
  // Hộ chiếu hết hạn trước ngày xuất cảnh đã có luật riêng; còn lại phải còn hạn ≥ 6 tháng từ ngày nhập cảnh.
  check(
    !!v.entryDate &&
      !!v.passportExpiresOn &&
      !(v.exitDate && v.exitDate > v.passportExpiresOn) &&
      v.passportExpiresOn < addMonths(v.entryDate, 6),
    'passportExpiresOn',
    'Hộ chiếu phải còn hạn ít nhất 6 tháng tính từ ngày nhập cảnh',
  );
}
