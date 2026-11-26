import type { Executor } from '../../db/database.js';
import { BusinessRuleError } from '../../shared/errors/index.js';
import { intakeRepository } from './group-intake.repository.js';
import { EvisaProfile, EvisaProfileRecord, type EvisaProfileData } from './evisa-profile.schemas.js';
import { LATIN_NAME, isCountryCode } from './evisa-rules.js';
const required: Partial<Record<keyof EvisaProfileData, string>> = {
  surname: 'Họ trên hộ chiếu',
  dateOfBirth: 'Ngày sinh',
  sex: 'Giới tính',
  birthPlace: 'Nơi sinh',
  passportNumber: 'Số hộ chiếu',
  passportType: 'Loại hộ chiếu',
  passportIssuedOn: 'Ngày cấp hộ chiếu',
  passportExpiresOn: 'Ngày hết hạn hộ chiếu',
  passportIssuingAuthority: 'Cơ quan/nơi cấp',
  registrationEmail: 'Email đăng ký',
  permanentAddress: 'Địa chỉ thường trú',
  visaEntryType: 'Một lần/nhiều lần',
  visaValidFrom: 'Hiệu lực visa từ',
  visaValidUntil: 'Hiệu lực visa đến',
  entryDate: 'Ngày nhập cảnh',
  exitDate: 'Ngày xuất cảnh',
  purposeOfEntry: 'Mục đích nhập cảnh',
  entryCheckpoint: 'Cửa khẩu nhập cảnh',
  exitCheckpoint: 'Cửa khẩu xuất cảnh',
  temporaryAddress: 'Địa chỉ lưu trú ở Việt Nam',
  temporaryProvince: 'Tỉnh/thành lưu trú',
  portraitDocumentId: 'Ảnh chân dung',
  passportDocumentId: 'Ảnh trang hộ chiếu',
  verification: 'Đối chiếu hồ sơ gốc',
};
/**
 * Mục còn thiếu / cần sửa để hồ sơ đủ điều kiện e-visa: lỗi theo luật ghi mới (dữ liệu cũ chưa đạt vẫn mở
 * được nhưng phải sửa trước khi "Đủ hồ sơ") + trường bắt buộc còn trống.
 */
export function evisaMissingFields(guest: { fullName: string; nationality: string; profile?: unknown }) {
  const strict = EvisaProfile.safeParse(guest.profile ?? {});
  const issues = strict.success ? [] : strict.error.issues.map((i) => i.message);
  const saved = EvisaProfileRecord.safeParse(guest.profile ?? {});
  if (!saved.success) return [...new Set(issues)];
  const missing: string[] = [];
  if (!guest.fullName.trim()) missing.push('Họ tên');
  else if (!LATIN_NAME.test(guest.fullName)) issues.push('Họ tên phải là chữ Latin in hoa không dấu');
  if (!guest.nationality.trim()) missing.push('Quốc tịch');
  else if (!isCountryCode(guest.nationality)) issues.push('Quốc tịch phải chọn lại theo mã quốc gia ISO');
  for (const [field, label] of Object.entries(required))
    if (!saved.data[field as keyof EvisaProfileData]) missing.push(label);
  return [...new Set([...issues, ...missing])];
}
export async function validateEvisaDocuments(ex: Executor, groupId: number, profile: EvisaProfileData) {
  const ids = [profile.portraitDocumentId, profile.passportDocumentId].filter(
    (id): id is number => id !== null,
  );
  if (!ids.length) return;
  const documents = await intakeRepository.documents(ex, groupId);
  for (const id of ids) {
    const doc = documents.find((d) => d.id === id);
    if (!doc || doc.kind === 'RESULT' || doc.mimeType !== 'image/jpeg' || doc.size >= 2 * 1024 * 1024)
      throw new BusinessRuleError(
        'Ảnh e-visa phải là JPG/JPEG dưới 2 MB, thuộc tài liệu hồ sơ của đúng đoàn',
      );
  }
}
