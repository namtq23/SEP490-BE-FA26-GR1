import { createHash } from 'node:crypto';
import type { z } from 'zod';
import type { Executor } from '../../db/database.js';
import type { TxRunner } from '../../db/transaction.js';
import { BusinessRuleError, ForbiddenError, NotFoundError } from '../../shared/errors/index.js';
import { operationsRepository as r } from './group-operations.repository.js';
import { intakeRepository as repo } from './group-intake.repository.js';
import type { IntakeDocumentInput } from './group-intake.schemas.js';

export function validateIntakeFile(name: string, base64: string) {
  if (base64.length > 6990508 || base64.length % 4 || /[^A-Za-z0-9+/=]/.test(base64))
    throw new BusinessRuleError('Tệp không hợp lệ');
  const bytes = Buffer.from(base64, 'base64');
  if (bytes.toString('base64') !== base64) throw new BusinessRuleError('Tệp không hợp lệ');
  if (!bytes.length || bytes.length > 5242880) throw new BusinessRuleError('Mỗi tệp tối đa 5 MB');
  const ext = name.split('.').pop()?.toLowerCase();
  const signatures: Record<string, { mime: string; valid: boolean }> = {
    pdf: { mime: 'application/pdf', valid: bytes.subarray(0, 5).toString() === '%PDF-' },
    png: { mime: 'image/png', valid: bytes.subarray(0, 8).toString('hex') === '89504e470d0a1a0a' },
    jpg: { mime: 'image/jpeg', valid: bytes.subarray(0, 3).toString('hex') === 'ffd8ff' },
    jpeg: { mime: 'image/jpeg', valid: bytes.subarray(0, 3).toString('hex') === 'ffd8ff' },
    xlsx: {
      mime: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      valid: bytes.subarray(0, 4).toString('hex') === '504b0304',
    },
    docx: {
      mime: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      valid: bytes.subarray(0, 4).toString('hex') === '504b0304',
    },
    csv: { mime: 'text/csv', valid: !bytes.includes(0) },
    txt: { mime: 'text/plain', valid: !bytes.includes(0) },
  };
  const format = signatures[ext ?? ''];
  if (!format?.valid)
    throw new BusinessRuleError('Chọn PDF, PNG, JPG, XLSX, DOCX, CSV hoặc TXT đúng định dạng');
  return {
    size: bytes.length,
    mimeType: format.mime,
    sha256: createHash('sha256').update(bytes).digest('hex'),
  };
}
export function createIntakeService(db: Executor, tx: TxRunner) {
  async function access(ex: Executor, actor: number, id: number, lock = false) {
    const group = await r.group(ex, id, lock);
    if (!group) throw new NotFoundError('đoàn', id);
    const seller = group.sellerId === actor && !!(await r.isSeller(ex, actor));
    const requests = await r.requests(ex, id);
    const staff =
      (await r.staff(ex)).some((u) => u.id === actor) &&
      requests.some((q) => q.kind === 'VISA' && q.assignedTo === actor && q.status !== 'DRAFT');
    if (!seller && !staff)
      throw new ForbiddenError('Tài liệu chỉ dành cho seller của đoàn và nhân viên visa được giao');
    return { seller, requests };
  }
  return {
    list: async (actor: number, id: number) => {
      await access(db, actor, id);
      return repo.documents(db, id);
    },
    download: async (actor: number, id: number, documentId: number) => {
      await access(db, actor, id);
      const doc = await repo.document(db, id, documentId);
      if (!doc) throw new NotFoundError('tài liệu', documentId);
      return doc;
    },
    upload: (actor: number, id: number, input: z.infer<typeof IntakeDocumentInput>) =>
      tx(actor, async (ex) => {
        const { seller, requests } = await access(ex, actor, id, true);
        if (seller && input.kind === 'RESULT') throw new ForbiddenError('Nhân viên visa cung cấp kết quả');
        const meta = validateIntakeFile(input.name, input.contentBase64);
        const doc = await repo.insert(
          ex,
          { ...meta, groupId: id, uploadedBy: actor, name: input.name, kind: input.kind },
          input.contentBase64,
        );
        const req = requests.find((q) => q.kind === 'VISA');
        if (req)
          await r.message(
            ex,
            req.id,
            actor,
            `Đính kèm ${input.kind === 'RESULT' ? 'kết quả' : 'tài liệu'}: ${input.name}`,
            'DOCUMENT',
          );
        return doc;
      }),
  };
}
