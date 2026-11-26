import { decodeDocument, MAX_DOCUMENT_BYTES, wordToText } from '../documents/document-file.js';
import { openPdf } from '../documents/pdf-pages.js';
import type { DocumentSection } from './supplier-doc.builder.js';

/** Tải file tối đa 30 s. */
const FETCH_TIMEOUT_MS = 30_000;

/**
 * Chỉ tải file từ Cloudinary (nơi FE upload HĐ/phụ lục/bảng giá) qua HTTPS: `document_url` do người dùng nhập,
 * worker không được tải URL tuỳ ý (tránh gọi vào mạng nội bộ).
 */
export function assertAllowedDocumentUrl(raw: string): URL {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new Error(`Đường dẫn tài liệu không hợp lệ: ${raw.slice(0, 200)}`);
  }
  const host = url.hostname.toLowerCase();
  if (url.protocol !== 'https:' || !(host === 'cloudinary.com' || host.endsWith('.cloudinary.com')))
    throw new Error(`Chỉ đọc tài liệu HTTPS trên Cloudinary, bỏ qua: ${url.origin}`);
  return url;
}

export type FetchLike = (url: string, init: RequestInit) => Promise<Response>;

export interface LoadedDocument {
  sections: DocumentSection[];
  /** Trang ảnh (scan) chưa có chữ — OCR ở BE-AQA-02. */
  imagePages: number[];
}

/** Tải file và lấy chữ: PDF theo từng trang; Word cả file một phần (không có số trang). */
export async function loadDocument(rawUrl: string, fetchImpl: FetchLike = fetch): Promise<LoadedDocument> {
  const url = assertAllowedDocumentUrl(rawUrl);
  const res = await fetchImpl(url.toString(), {
    redirect: 'error',
    signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
  });
  if (!res.ok) throw new Error(`Tải tài liệu lỗi HTTP ${res.status}: ${url.pathname}`);
  const declared = Number(res.headers.get('content-length') ?? 0);
  if (declared > MAX_DOCUMENT_BYTES) throw new Error('Tài liệu lớn hơn 10 MB, bỏ qua.');
  const bytes = Buffer.from(await res.arrayBuffer());
  const { kind } = decodeDocument(bytes.toString('base64'));
  if (kind !== 'PDF') return { sections: [{ page: null, text: wordToText(kind, bytes) }], imagePages: [] };
  const pdf = await openPdf(new Uint8Array(bytes));
  return {
    sections: pdf.pages.filter((p) => p.markdown).map((p) => ({ page: p.page, text: p.markdown })),
    imagePages: pdf.pages.filter((p) => p.hasImage).map((p) => p.page),
  };
}
