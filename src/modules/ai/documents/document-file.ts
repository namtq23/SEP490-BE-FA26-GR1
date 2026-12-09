import { BusinessRuleError } from '../../../shared/errors/index.js';
import { isCfb } from './cfb.js';
import { docToText } from './word-doc.js';
import { docxToText, isZip } from './word-docx.js';

/** Giới hạn file đối tác gửi: 30 MB. */
export const MAX_DOCUMENT_BYTES = 30 * 1024 * 1024;

export type DocumentKind = 'PDF' | 'DOC' | 'DOCX';

/** Giải mã base64, kiểm dung lượng và nhận loại file theo nội dung (không tin đuôi file). Sai → 422. */
export function decodeDocument(contentBase64: string): { kind: DocumentKind; bytes: Buffer } {
  const bytes = Buffer.from(contentBase64.replace(/^data:[^,]*,/, ''), 'base64');
  if (!bytes.length) throw new BusinessRuleError('File rỗng.');
  if (bytes.length > MAX_DOCUMENT_BYTES) throw new BusinessRuleError('File tối đa 30 MB.');
  if (bytes.subarray(0, 5).toString('latin1') === '%PDF-') return { kind: 'PDF', bytes };
  if (isCfb(bytes)) return { kind: 'DOC', bytes };
  if (isZip(bytes)) return { kind: 'DOCX', bytes };
  throw new BusinessRuleError(
    'Chỉ nhận file PDF hoặc Word (.doc, .docx). File khác: mở ra, copy nội dung rồi dán vào.',
  );
}

/** Chữ của file Word (đoạn theo dòng, ô bảng cách " | "). Ảnh trong file Word chưa đọc. */
export function wordToText(kind: Exclude<DocumentKind, 'PDF'>, bytes: Buffer): string {
  try {
    return kind === 'DOC' ? docToText(bytes) : docxToText(bytes);
  } catch {
    throw new BusinessRuleError(
      'Không đọc được file Word (hỏng, có mật khẩu hoặc không phải tài liệu Word).',
    );
  }
}
