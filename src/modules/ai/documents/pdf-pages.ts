import { extractImages, extractTextItems, getDocumentProxy, inspectPages } from 'unpdf';
import { BusinessRuleError } from '../../../shared/errors/index.js';
import { pageMarkdown } from './pdf-layout.js';
import { downscale, encodePng } from './png.js';

/** PDF đối tác tối đa 40 trang (dung lượng kiểm ở document-file). */
export const MAX_PDF_PAGES = 40;
/** Trang có ít hơn số ký tự này (không tính khoảng trắng) coi như trang ảnh → cần OCR. */
const MIN_PAGE_CHARS = 30;
/** Ảnh trang gửi model: cạnh dài 1536 px (chữ Hán cỡ thường vẫn rõ), bỏ ảnh nhỏ hơn 300 px. */
const IMAGE_MAX_SIDE = 1536;
const MIN_IMAGE_SIDE = 300;
/** Trang ảnh cần OCR khi ảnh phủ ≥ 30% trang (bỏ trang trắng/chỉ có logo nhỏ). */
const MIN_IMAGE_COVERAGE = 0.3;

export interface PdfPage {
  page: number;
  /** Markdown dựng từ chữ của trang ('' nếu là trang ảnh). */
  markdown: string;
  /** Trang ảnh có ảnh đủ lớn để OCR. */
  hasImage: boolean;
  /** Số ký tự (không tính khoảng trắng) trích được từ lớp chữ của trang — BE-AQA-02 dùng để chọn trang cần OCR. */
  chars?: number;
}

export interface PdfDocument {
  pages: PdfPage[];
  /** Ảnh trang (data URL PNG) — chỉ đọc khi cần OCR. */
  pageImage(page: number): Promise<string | null>;
}

const visibleChars = (s: string) => s.replace(/\s/g, '').length;

/** Mở PDF: Markdown của từng trang có chữ; trang ảnh để OCR sau. Không ghi file ra đĩa. */
export async function openPdf(bytes: Uint8Array): Promise<PdfDocument> {
  let pdf;
  try {
    pdf = await getDocumentProxy(bytes);
  } catch {
    throw new BusinessRuleError('Không mở được file PDF (hỏng hoặc có mật khẩu).');
  }
  if (pdf.numPages > MAX_PDF_PAGES) throw new BusinessRuleError(`PDF tối đa ${MAX_PDF_PAGES} trang.`);
  const { items } = await extractTextItems(pdf);
  const pages: PdfPage[] = [];
  for (let i = 0; i < pdf.numPages; i++) {
    const pageItems = items[i] ?? [];
    const chars = visibleChars(pageItems.map((t) => t.str).join(''));
    const markdown = chars >= MIN_PAGE_CHARS ? pageMarkdown(pageItems) : '';
    pages.push({ page: i + 1, markdown, hasImage: false, chars });
  }
  // Đo phần ảnh phủ trang (không giải mã ảnh) — trang ảnh chỉ OCR khi ảnh phủ phần lớn trang.
  const inspected = await inspectPages(pdf);
  for (const p of pages)
    p.hasImage = !p.markdown && (inspected.pages[p.page - 1]?.imageCoverage ?? 0) >= MIN_IMAGE_COVERAGE;
  return {
    pages,
    async pageImage(page) {
      const images = await extractImages(pdf, page);
      const biggest = images.sort((a, b) => b.width * b.height - a.width * a.height)[0];
      if (!biggest || Math.min(biggest.width, biggest.height) < MIN_IMAGE_SIDE) return null;
      return `data:image/png;base64,${encodePng(downscale(biggest, IMAGE_MAX_SIDE)).toString('base64')}`;
    },
  };
}
