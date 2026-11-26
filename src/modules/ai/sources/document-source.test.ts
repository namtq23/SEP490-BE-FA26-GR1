import { describe, expect, it, vi } from 'vitest';
import { makePdf } from '../../../../test/helpers/pdf-fixtures.js';
import { assertAllowedDocumentUrl, loadDocument, type FetchLike } from './document-source.js';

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
    const doc = await loadDocument(URL_OK, fetchImpl);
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
      await expect(loadDocument(bad, fetchImpl)).rejects.toThrow();
    expect(fetchImpl).not.toHaveBeenCalled();
    expect(assertAllowedDocumentUrl('https://res.cloudinary.com/a.pdf').hostname).toBe('res.cloudinary.com');
  });

  it('HTTP lỗi hoặc file quá 10 MB → lỗi (việc nhúng thử lại / FAILED)', async () => {
    await expect(loadDocument(URL_OK, respond(Buffer.from(''), { status: 404 }))).rejects.toThrow(/HTTP 404/);
    await expect(
      loadDocument(
        URL_OK,
        respond(Buffer.from('%PDF-'), { headers: { 'content-length': String(11 * 1024 * 1024) } }),
      ),
    ).rejects.toThrow(/10 MB/);
  });
});
