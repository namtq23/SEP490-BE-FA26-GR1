import type { Executor } from '../../../db/database.js';
import { ForbiddenError, NotFoundError } from '../../../shared/errors/index.js';
import { pricesRepository } from '../../prices/prices.repository.js';
import { repositoryCategories } from '../../prices/repository-scope.js';
import type { Asker } from '../ask/ask.service.js';
import { fileDocRepository as files } from '../sources/file-doc.repository.js';
import { noteDocRepository as notes } from '../sources/note-doc.repository.js';

/** Nguồn mở được từ trích dẫn (7 loại nguồn của hỏi đáp tài liệu). */
export const OPENABLE_SOURCE_TYPES = [
  'CONTRACT_DOC',
  'ADDENDUM_DOC',
  'PRICE_SHEET_DOC',
  'SERVICE_CONDITION',
  'SURVEY_NOTE',
  'FEEDBACK_COMMENT',
  'VISA_NOTE',
] as const;
export type OpenableSourceType = (typeof OPENABLE_SOURCE_TYPES)[number];

export interface OpenedSource {
  /** File gốc (Cloudinary) — chỉ với HĐ / phụ lục / bảng giá. */
  url: string | null;
  /** Màn hình tương ứng trong app (FE), vd hồ sơ NCC, phiếu khảo sát. */
  path: string;
  page: number | null;
  mime: string | null;
}

const MIME: Record<string, string> = {
  pdf: 'application/pdf',
  doc: 'application/msword',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
};

export function mimeOf(url: string): string | null {
  try {
    const ext = new URL(url).pathname.split('.').pop()?.toLowerCase() ?? '';
    return MIME[ext] ?? null;
  } catch {
    return null;
  }
}

/**
 * BE-AQA-06 — GET /ai/sources/:sourceType/:sourceId/open (spec BE-AQA §6 "Mở tài liệu gốc"). Kiểm quyền TRƯỚC khi
 * trả URL: loại dịch vụ của NCC phải nằm trong phạm vi người hỏi được xem (như Kho giá / lọc tìm kiếm);
 * phản hồi khách chỉ cho người xem được báo cáo phản hồi. Nguồn không có file trả đường dẫn màn hình trong app.
 */
export function createSourceOpenService(deps: {
  db: Executor;
  categoriesOf?: (userId: number) => Promise<string[] | null>;
}) {
  const { db } = deps;
  const categoriesOf =
    deps.categoriesOf ??
    (async (userId: number) => repositoryCategories(await pricesRepository.repositoryAccess(db, userId)));

  async function requireCategory(user: Asker, category: string) {
    const allowed = await categoriesOf(user.id);
    if (allowed && !allowed.includes(category)) throw new ForbiddenError('Không có quyền xem tài liệu này');
  }

  function fileResult(url: string | null, path: string, page: number | null): OpenedSource {
    if (!url) throw new NotFoundError('file tài liệu');
    return { url, path, page, mime: mimeOf(url) };
  }

  async function open(
    user: Asker,
    sourceType: OpenableSourceType,
    sourceId: number,
    page: number | null,
  ): Promise<OpenedSource> {
    const missing = () => new NotFoundError('nguồn', `${sourceType}:${sourceId}`);
    switch (sourceType) {
      case 'CONTRACT_DOC': {
        const c = await files.contract(db, sourceId);
        if (!c) throw missing();
        await requireCategory(user, c.serviceCategory);
        return fileResult(c.documentUrl, `/suppliers/${c.supplierId}`, page);
      }
      case 'ADDENDUM_DOC': {
        const a = await files.addendum(db, sourceId);
        if (!a) throw missing();
        await requireCategory(user, a.serviceCategory);
        return fileResult(a.documentUrl, `/suppliers/${a.supplierId}`, page);
      }
      case 'PRICE_SHEET_DOC': {
        const s = await files.priceSheet(db, sourceId);
        if (!s) throw missing();
        await requireCategory(user, s.serviceCategory);
        return fileResult(s.documentUrl, `/price-sheets/${s.id}`, page);
      }
      case 'SERVICE_CONDITION': {
        const p = await notes.servicePrice(db, sourceId);
        if (!p) throw missing();
        await requireCategory(user, p.serviceCategory);
        return { url: null, path: `/suppliers/${p.supplierId}`, page: null, mime: null };
      }
      case 'SURVEY_NOTE': {
        const s = await notes.survey(db, sourceId);
        if (!s) throw missing();
        await requireCategory(user, s.serviceCategory);
        return { url: null, path: `/suppliers/${s.supplierId}/surveys/${s.id}`, page: null, mime: null };
      }
      case 'FEEDBACK_COMMENT': {
        if (!user.canSeeFeedback) throw new ForbiddenError('Không có quyền xem phản hồi khách');
        const f = await notes.feedback(db, sourceId);
        if (!f) throw missing();
        return { url: null, path: `/quotes/${f.quotationId}/feedback`, page: null, mime: null };
      }
      case 'VISA_NOTE': {
        const v = await notes.visa(db, sourceId);
        if (!v) throw missing();
        await requireCategory(user, v.serviceCategory);
        return { url: null, path: `/suppliers/${v.supplierId}`, page: null, mime: null };
      }
    }
  }

  return { open };
}

export type SourceOpenService = ReturnType<typeof createSourceOpenService>;
