import { extractImages, extractText, getDocumentProxy } from 'unpdf';
import { BusinessRuleError } from '../../../shared/errors/index.js';
import { downscale, encodePng } from './png.js';

/** Giới hạn file đối tác gửi: 10 MB, 40 trang. */
export const MAX_PDF_BYTES = 10 * 1024 * 1024;
export const MAX_PDF_PAGES = 40;
/** Trang có ít hơn số ký tự này (không tính khoảng trắng) coi như trang ảnh. */
const MIN_PAGE_CHARS = 30;
/** Tổng chữ dưới ngưỡng này → PDF scan: đọc ảnh trang bằng model. */
export const MIN_DOC_CHARS = 200;
/** Đọc ảnh tối đa 6 trang đầu, cạnh dài 1536 px (chi phí token có giới hạn). */
export const MAX_IMAGE_PAGES = 6;
const IMAGE_MAX_SIDE = 1536;
const MIN_IMAGE_SIDE = 300;

export interface PdfContent {
  pages: number;
  /** Chữ các trang có chữ, mỗi trang có tiêu đề "[Trang n]", đã cắt theo maxChars. */
  text: string;
  textPages: number[];
  /** Trang chỉ có ảnh (không lấy được chữ). */
  imageOnlyPages: number[];
  /** Ảnh trang gửi model (data URL PNG) — chỉ khi PDF gần như không có chữ. */
  images: string[];
  imagePages: number[];
  truncated: boolean;
}

const visibleChars = (s: string) => s.replace(/\s/g, '').length;

/** Giải mã base64 và kiểm đúng PDF, dung lượng — sai thì 422 câu tiếng Việt. */
export function decodePdf(contentBase64: string): Uint8Array {
  const bytes = Buffer.from(contentBase64.replace(/^data:[^,]*,/, ''), 'base64');
  if (!bytes.length) throw new BusinessRuleError('File PDF rỗng.');
  if (bytes.length > MAX_PDF_BYTES) throw new BusinessRuleError('File PDF tối đa 10 MB.');
  if (bytes.subarray(0, 5).toString('latin1') !== '%PDF-')
    throw new BusinessRuleError('File không phải PDF. Hãy tải file .pdf hoặc dán văn bản.');
  return new Uint8Array(bytes);
}

/** Ảnh lớn nhất của trang (trang scan = 1 ảnh phủ kín) → thu nhỏ → PNG data URL. */
async function pageImage(pdf: Awaited<ReturnType<typeof getDocumentProxy>>, page: number) {
  const images = await extractImages(pdf, page);
  const biggest = images.sort((a, b) => b.width * b.height - a.width * a.height)[0];
  if (!biggest || Math.min(biggest.width, biggest.height) < MIN_IMAGE_SIDE) return null;
  const png = encodePng(downscale(biggest, IMAGE_MAX_SIDE));
  return `data:image/png;base64,${png.toString('base64')}`;
}

/**
 * Đọc PDF yêu cầu/chương trình đối tác: lấy chữ từng trang (PDF thường); PDF scan (gần như không có chữ) thì
 * lấy ảnh tối đa MAX_IMAGE_PAGES trang đầu để model đọc. Không ghi file ra đĩa.
 */
export async function readPdf(bytes: Uint8Array, maxChars: number): Promise<PdfContent> {
  let pdf;
  try {
    pdf = await getDocumentProxy(bytes);
  } catch {
    throw new BusinessRuleError('Không mở được file PDF (hỏng hoặc có mật khẩu).');
  }
  if (pdf.numPages > MAX_PDF_PAGES) throw new BusinessRuleError(`PDF tối đa ${MAX_PDF_PAGES} trang.`);
  const { text } = await extractText(pdf, { mergePages: false });
  const textPages: number[] = [];
  const imageOnlyPages: number[] = [];
  const parts: string[] = [];
  text.forEach((t, i) => {
    if (visibleChars(t) >= MIN_PAGE_CHARS) {
      textPages.push(i + 1);
      parts.push(`[Trang ${i + 1}]\n${t.trim()}`);
    } else imageOnlyPages.push(i + 1);
  });
  const joined = parts.join('\n\n');
  const truncated = joined.length > maxChars;
  const out: PdfContent = {
    pages: pdf.numPages,
    text: truncated ? joined.slice(0, maxChars) : joined,
    textPages,
    imageOnlyPages,
    images: [],
    imagePages: [],
    truncated,
  };
  if (visibleChars(joined) < MIN_DOC_CHARS)
    for (const page of imageOnlyPages.slice(0, MAX_IMAGE_PAGES)) {
      const url = await pageImage(pdf, page);
      if (url) {
        out.images.push(url);
        out.imagePages.push(page);
      }
    }
  return out;
}
