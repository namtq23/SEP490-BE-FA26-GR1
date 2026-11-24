import type { Executor } from '../../db/database.js';
import type { z } from 'zod';
import type { GuestImportInput } from './group-intake.schemas.js';
import { validateIntakeFile } from './group-intake.service.js';
import { intakeRepository } from './group-intake.repository.js';
import { BusinessRuleError } from '../../shared/errors/index.js';
type Row = z.infer<typeof GuestImportInput>['guests'][number];
export function validateImportImages(rows: Row[]) {
  let total = 0;
  for (const row of rows)
    for (const image of Object.values(row.images ?? {})) {
      if (!image) continue;
      const meta = validateIntakeFile(image.name, image.contentBase64);
      if (meta.mimeType !== 'image/jpeg' || meta.size >= 2097152)
        throw new BusinessRuleError('Ảnh nhập từ Excel phải là JPG/JPEG dưới 2 MB');
      total += meta.size;
    }
  if (total > 12 * 1024 * 1024)
    throw new BusinessRuleError('Tổng ảnh mỗi lần nhập tối đa 12 MB; chia nhỏ danh sách để nhập tiếp');
}
export async function storeImportImages(ex: Executor, actor: number, groupId: number, row: Row) {
  const { images, ...guest } = row;
  const profile = { ...guest.profile };
  for (const [slot, image] of Object.entries(images ?? {})) {
    if (!image) continue;
    const meta = validateIntakeFile(image.name, image.contentBase64);
    const doc = await intakeRepository.insert(
      ex,
      { ...meta, groupId, uploadedBy: actor, name: image.name, kind: 'SUPPLEMENT' },
      image.contentBase64,
    );
    if (slot === 'passport') profile.passportDocumentId = doc.id;
    else profile.portraitDocumentId = doc.id;
  }
  return { ...guest, profile };
}
