import { decodeDocument, MAX_DOCUMENT_BYTES, wordToText } from '../documents/document-file.js';
import { openPdf, type PdfDocument } from '../documents/pdf-pages.js';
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
  /** Trang scan chưa đọc được chữ: không bật OCR, quá số trang OCR, hoặc OCR lỗi. */
  imagePages: number[];
}

/** Trang trích được ít hơn số ký tự này (không tính khoảng trắng) coi là trang scan → OCR (BE-AQA-02). */
export const OCR_MIN_PAGE_CHARS = 50;

export interface PageOcr {
  /** Ảnh trang (data URL) → Markdown. Lỗi thì ném; trang đó được để lại trong `imagePages`. */
  read(image: string, page: number): Promise<string>;
  /** Số trang OCR tối đa mỗi file (AI_PDF_OCR_MAX_PAGES). */
  maxPages: number;
  onError?(page: number, err: unknown): void;
}

export interface LoadOptions {
  fetchImpl?: FetchLike;
  ocr?: PageOcr;
  /** Mở PDF (test truyền PDF giả). */
  open?: (bytes: Uint8Array) => Promise<PdfDocument>;
}

/**
 * PDF → các phần theo trang. Trang < 50 ký tự trích được và có ảnh trang: nhờ model đọc ảnh chép lại (ocr = true).
 * Trang không có ảnh đủ lớn giữ nguyên chữ ít ỏi trích được.
 */
export async function pdfSections(doc: PdfDocument, ocr?: PageOcr): Promise<LoadedDocument> {
  const sections: DocumentSection[] = [];
  const imagePages: number[] = [];
  let ocrUsed = 0;
  for (const p of doc.pages) {
    const chars = p.chars ?? p.markdown.replace(/\s/g, '').length;
    if (chars >= OCR_MIN_PAGE_CHARS) {
      sections.push({ page: p.page, text: p.markdown, ocr: false });
      continue;
    }
    const image = ocr && ocrUsed < ocr.maxPages ? await doc.pageImage(p.page) : null;
    if (!image) {
      if (p.markdown) sections.push({ page: p.page, text: p.markdown, ocr: false });
      if (p.hasImage) imagePages.push(p.page);
      continue;
    }
    ocrUsed++;
    try {
      const text = (await ocr!.read(image, p.page)).trim();
      if (text) sections.push({ page: p.page, text, ocr: true });
      else if (p.markdown) sections.push({ page: p.page, text: p.markdown, ocr: false });
    } catch (err) {
      ocr!.onError?.(p.page, err);
      if (p.markdown) sections.push({ page: p.page, text: p.markdown, ocr: false });
      imagePages.push(p.page);
    }
  }
  return { sections, imagePages };
}

/** Tải file và lấy chữ: PDF theo từng trang (kèm OCR trang scan nếu có `ocr`); Word cả file một phần. */
export async function loadDocument(rawUrl: string, opts: LoadOptions = {}): Promise<LoadedDocument> {
  const fetchImpl = opts.fetchImpl ?? fetch;
  const url = assertAllowedDocumentUrl(rawUrl);
  const res = await fetchImpl(url.toString(), {
    redirect: 'error',
    signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
  });
  if (!res.ok) throw new Error(`Tải tài liệu lỗi HTTP ${res.status}: ${url.pathname}`);
  const declared = Number(res.headers.get('content-length') ?? 0);
  if (declared > MAX_DOCUMENT_BYTES) throw new Error('Tài liệu lớn hơn 30 MB, bỏ qua.');
  const bytes = Buffer.from(await res.arrayBuffer());
  const { kind } = decodeDocument(bytes.toString('base64'));
  if (kind !== 'PDF')
    return { sections: [{ page: null, text: wordToText(kind, bytes), ocr: false }], imagePages: [] };
  const pdf = await (opts.open ?? openPdf)(new Uint8Array(bytes));
  return pdfSections(pdf, opts.ocr);
}
