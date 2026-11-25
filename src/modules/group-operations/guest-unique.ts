import { BusinessRuleError } from '../../shared/errors/index.js';

/*
 * Trường phải duy nhất trong một đoàn — khớp FE `features/group-operations/evisa-unique.ts`:
 * - Số hộ chiếu (bỏ khoảng trắng, không phân biệt hoa thường).
 * - Khách chưa có số hộ chiếu: họ tên (không dấu, không phân biệt hoa thường) + quốc tịch + ngày sinh.
 * - Ảnh hộ chiếu / chân dung: một tệp — và một nội dung ảnh (cùng SHA-256, tải lên hai lần) — chỉ gắn cho
 *   một khách.
 * Không bắt duy nhất email nhận kết quả (thường là email chung của đại lý) và điện thoại.
 */
interface Row {
  fullName: string;
  nationality: string;
  profile: {
    passportNumber: string;
    dateOfBirth: string;
    portraitDocumentId: number | null;
    passportDocumentId: number | null;
  };
}

const latin = (s: string) =>
  s.normalize('NFD').replace(/\p{M}/gu, '').replace(/[đĐ]/g, 'D').toUpperCase().replace(/\s+/g, ' ').trim();

export function identityKey(row: Row) {
  const passport = row.profile.passportNumber.replace(/\s/g, '').toUpperCase();
  if (passport) return `p:${passport}`;
  return `n:${latin(row.fullName)}|${row.nationality.trim().toUpperCase()}|${row.profile.dateOfBirth}`;
}

/**
 * Ném lỗi nghiệp vụ khi khách mới / đang sửa (`incoming`) trùng khách đã có (`existing`) hoặc trùng nhau.
 * Trùng sẵn giữa các khách cũ không chặn thao tác khác. `hashes`: id tài liệu → SHA-256 của đoàn, để bắt cùng
 * một ảnh tải lên hai lần rồi gắn cho hai khách.
 */
export function assertUniqueGuests(
  existing: Row[],
  incoming: Row[],
  hashes: Map<number, string> = new Map(),
) {
  const people = new Map<string, string>();
  const photos = new Map<string, { index: number; name: string }>();
  const photoKeys = (row: Row) =>
    [row.profile.passportDocumentId, row.profile.portraitDocumentId]
      .filter((id): id is number => !!id)
      .map((id) => hashes.get(id) ?? `id:${id}`);
  const rows = [...existing, ...incoming];
  for (const [index, row] of rows.entries()) {
    const checking = index >= existing.length;
    const key = identityKey(row);
    const same = people.get(key);
    if (checking && same !== undefined)
      throw new BusinessRuleError(
        key.startsWith('p:')
          ? `Số hộ chiếu của ${row.fullName} trùng với khách ${same} trong đoàn. Sửa hồ sơ hiện có thay vì nhập lại.`
          : `Khách trùng: ${row.fullName} (cùng họ tên, quốc tịch, ngày sinh với ${same}). Nhập số hộ chiếu để phân biệt hoặc sửa hồ sơ hiện có.`,
      );
    if (!people.has(key)) people.set(key, row.fullName);
    for (const photo of photoKeys(row)) {
      const owner = photos.get(photo);
      // Cùng khách dùng một ảnh cho cả 2 ô đã có luật riêng ở EvisaProfile; ở đây chỉ chặn giữa các khách.
      if (checking && owner && owner.index !== index)
        throw new BusinessRuleError(
          `Ảnh hồ sơ của ${row.fullName} đang gắn cho khách ${owner.name}. Mỗi ảnh chỉ gắn cho một khách.`,
        );
      if (!owner) photos.set(photo, { index, name: row.fullName });
    }
  }
}
