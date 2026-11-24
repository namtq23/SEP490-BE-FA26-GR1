import type { Executor } from '../../db/database.js';
import { BusinessRuleError } from '../../shared/errors/index.js';
import { intakeRepository } from './group-intake.repository.js';
import { EvisaProfile, type EvisaProfileData } from './evisa-profile.schemas.js';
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
export function evisaMissingFields(guest: { fullName: string; nationality: string; profile?: unknown }) {
  const parsed = EvisaProfile.safeParse(guest.profile ?? {});
  if (!parsed.success) return [...new Set(parsed.error.issues.map((i) => i.message))];
  const missing: string[] = [];
  if (!guest.fullName.trim()) missing.push('Họ tên');
  if (!guest.nationality.trim()) missing.push('Quốc tịch');
  for (const [field, label] of Object.entries(required))
    if (!parsed.data[field as keyof EvisaProfileData]) missing.push(label);
  return missing;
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
