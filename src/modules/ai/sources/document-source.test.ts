import { describe, expect, it, vi } from 'vitest';
import { makePdf } from '../../../../test/helpers/pdf-fixtures.js';
import type { PdfDocument } from '../documents/pdf-pages.js';
import { assertAllowedDocumentUrl, loadDocument, pdfSections, type FetchLike } from './document-source.js';

const URL_OK = 'https://res.cloudinary.com/bbk/raw/upload/v1/hd-fur-2026-01.pdf';

const respond = (body: Buffer, init: ResponseInit = {}): FetchLike =>
  vi.fn(async () => new Response(new Uint8Array(body), { status: 200, ...init }));

describe('tải tài liệu NCC', () => {
  it('PDF chia đúng trang: trang có chữ thành phần riêng, trang scan để OCR sau', async () => {
    const pdf = makePdf([
      { text: ['Article 1. Room rates', 'Deluxe Garden: see price list'] },
      { image: { width: 1200, height: 1700 } },
      { text: ['Compulsory Gala Dinner on 24 Dec: VND 2,500,000 net/person'] },
    ]);
    const fetchImpl = respond(pdf);
    const doc = await loadDocument(URL_OK, { fetchImpl });
    expect(doc.sections.map((s) => s.page)).toEqual([1, 3]);
    expect(doc.sections[1]!.text).toContain('Compulsory Gala Dinner on 24 Dec');
    expect(doc.imagePages).toEqual([2]);
    expect(fetchImpl).toHaveBeenCalledWith(URL_OK, expect.objectContaining({ redirect: 'error' }));
  });

  it('chỉ tải HTTPS trên Cloudinary (không gọi URL tuỳ ý / mạng nội bộ)', async () => {
    const fetchImpl = respond(Buffer.from(''));
    for (const bad of [
      'http://res.cloudinary.com/x.pdf',
      'https://169.254.169.254/latest/meta-data',
      'https://evil-cloudinary.com/x.pdf',
      'không phải url',
    ])
      await expect(loadDocument(bad, { fetchImpl })).rejects.toThrow();
    expect(fetchImpl).not.toHaveBeenCalled();
    expect(assertAllowedDocumentUrl('https://res.cloudinary.com/a.pdf').hostname).toBe('res.cloudinary.com');
  });

  it('HTTP lỗi hoặc file quá 30 MB → lỗi (việc nhúng thử lại / FAILED)', async () => {
    await expect(
      loadDocument(URL_OK, { fetchImpl: respond(Buffer.from(''), { status: 404 }) }),
    ).rejects.toThrow(/HTTP 404/);
    await expect(
      loadDocument(URL_OK, {
        fetchImpl: respond(Buffer.from('%PDF-'), { headers: { 'content-length': String(31 * 1024 * 1024) } }),
      }),
    ).rejects.toThrow(/30 MB/);
  });
});

/** PDF giả: mỗi trang { chars, markdown, ảnh? } — không cần dựng PDF thật. */
function fakePdf(pages: { chars: number; markdown?: string; image?: boolean }[]): PdfDocument {
  return {
    pages: pages.map((p, i) => ({
      page: i + 1,
      markdown: p.markdown ?? '',
      hasImage: p.image === true && !p.markdown,
      chars: p.chars,
    })),
    pageImage: async (page) => (pages[page - 1]?.image ? `data:image/png;base64,P${page}` : null),
  };
}

describe('OCR trang scan khi nhúng (BE-AQA-02)', () => {
  const ocr = (reply: (page: number) => string | Error, maxPages = 15) => {
    const read = vi.fn(async (_image: string, page: number) => {
      const r = reply(page);
      if (r instanceof Error) throw r;
      return r;
    });
    return { read, maxPages, onError: vi.fn() };
  };

  it('chỉ OCR trang < 50 ký tự trích được (có ảnh trang); trang đủ chữ giữ nguyên, ocr = false', async () => {
    const o = ocr((p) => `Chữ đọc từ ảnh trang ${p}`);
    const doc = await pdfSections(
      fakePdf([
        {
          chars: 120,
          markdown: 'Điều 1. Giá phòng Deluxe Garden áp dụng từ 01/01/2026 đến 31/12/2026, đã gồm VAT.',
        },
        { chars: 0, image: true },
        { chars: 35, markdown: 'PHỤ LỤC 2 — trang 3', image: true },
        { chars: 0 }, // trang trắng, không có ảnh
      ]),
      o,
    );
    expect(o.read.mock.calls.map((c) => c[1])).toEqual([2, 3]);
    expect(doc.sections).toEqual([
      expect.objectContaining({ page: 1, ocr: false }),
      { page: 2, text: 'Chữ đọc từ ảnh trang 2', ocr: true },
      { page: 3, text: 'Chữ đọc từ ảnh trang 3', ocr: true },
    ]);
    expect(doc.imagePages).toEqual([]);
  });

  it('quá số trang OCR hoặc OCR lỗi: trang đó để lại imagePages, lỗi không làm hỏng cả tài liệu', async () => {
    const o = ocr((p) => (p === 1 ? new Error('budget') : 'ok'), 2);
    const doc = await pdfSections(
      fakePdf([
        { chars: 0, image: true },
        { chars: 0, image: true },
        { chars: 0, image: true },
      ]),
      o,
    );
    expect(o.read).toHaveBeenCalledTimes(2);
    expect(o.onError).toHaveBeenCalledWith(1, expect.any(Error));
    expect(doc.sections).toEqual([{ page: 2, text: 'ok', ocr: true }]);
    expect(doc.imagePages).toEqual([1, 3]);
  });

  it('không bật OCR: trang scan để lại imagePages như trước', async () => {
    const doc = await pdfSections(fakePdf([{ chars: 0, image: true }]));
    expect(doc).toEqual({ sections: [], imagePages: [1] });
  });

  it('loadDocument dùng OCR cho PDF tải về', async () => {
    const pdf = makePdf([{ text: ['Article 1. Room rates'] }]);
    const o = ocr(() => 'chép từ ảnh');
    const doc = await loadDocument(URL_OK, {
      fetchImpl: respond(pdf),
      ocr: o,
      open: async () => fakePdf([{ chars: 10, markdown: 'Article 1', image: true }]),
    });
    expect(doc.sections).toEqual([{ page: 1, text: 'chép từ ảnh', ocr: true }]);
  });
});
