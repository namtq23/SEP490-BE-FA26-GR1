import { inflateSync } from 'node:zlib';
import { describe, expect, it, vi } from 'vitest';
import { makePdf } from '../../../../test/helpers/pdf-fixtures.js';
import { TooManyRequestsError, UpstreamError } from '../../../shared/errors/index.js';
import { pageMarkdown, toRows, type TextItem } from './pdf-layout.js';
import { createPdfMarkdownService, pageList } from './pdf-markdown.service.js';
import { decodePdf, openPdf, type PdfDocument } from './pdf-pages.js';
import { downscale, encodePng } from './png.js';

const item = (str: string, x: number, y: number, width = str.length * 6): TextItem => ({
  str,
  x,
  y,
  width,
  fontSize: 10,
});

describe('dựng Markdown từ vị trí chữ', () => {
  it('gom mẩu chữ cùng dòng, tách ô theo khoảng trống lớn', () => {
    const rows = toRows([item('Ngày', 50, 700, 24), item('1', 78, 700, 6), item('Hà Nội', 200, 700, 36)]);
    expect(rows).toEqual([['Ngày 1', 'Hà Nội']]);
  });

  it('mỗi dòng một hàng, cột cách nhau " | " (dấu | trong chữ được thoát)', () => {
    const md = pageMarkdown([
      item('Tour Phu Quoc 5N4D', 50, 800),
      item('Ngay', 50, 760, 24),
      item('Hanh trinh', 150, 760),
      item('Sang', 300, 760, 24),
      item('Toi', 400, 760, 18),
      item('D1', 50, 740, 12),
      item('Ha Noi - Phu Quoc', 150, 740),
      item('Tu tuc', 300, 740),
      item('Bun ca | dac san', 400, 740),
      item('Ghi chu: gio Viet Nam cham 1 tieng', 50, 700),
    ]);
    expect(md).toBe(
      [
        'Tour Phu Quoc 5N4D',
        'Ngay | Hanh trinh | Sang | Toi',
        'D1 | Ha Noi - Phu Quoc | Tu tuc | Bun ca \\| dac san',
        'Ghi chu: gio Viet Nam cham 1 tieng',
      ].join('\n'),
    );
  });

  it('ô xuống dòng làm lệch số cột: vẫn giữ ranh giới cột, không đoán thành bảng', () => {
    const md = pageMarkdown([
      item('D1', 50, 760, 12),
      item('Tham Quyen - Phu Quoc', 150, 760),
      item('Tu tuc', 300, 760),
      item('Tu tuc', 400, 760),
      item('Bun ca', 400, 748),
    ]);
    expect(md).toBe('D1 | Tham Quyen - Phu Quoc | Tu tuc | Tu tuc\nBun ca');
  });
});

describe('mở PDF', () => {
  const lines = ['Tour Phu Quoc 5 ngay 4 dem', 'Ngay 1: Ha Noi - Phu Quoc, nhan phong khach san 5 sao'];

  it('trang có chữ → Markdown; trang ảnh phủ kín → cần OCR; ảnh thu nhỏ còn cạnh dài 1536', async () => {
    const doc = await openPdf(
      new Uint8Array(makePdf([{ image: { width: 2000, height: 2800 } }, { text: lines }])),
    );
    expect(doc.pages.map((p) => [p.page, !!p.markdown, p.hasImage])).toEqual([
      [1, false, true],
      [2, true, false],
    ]);
    expect(doc.pages[1]!.markdown).toContain('Ngay 1: Ha Noi - Phu Quoc');
    const png = Buffer.from((await doc.pageImage(1))!.split(',')[1]!, 'base64');
    expect([png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual([1097, 1536]);
  });

  it('từ chối file không phải PDF, rỗng, quá 10 MB hoặc hỏng bằng 422', async () => {
    expect(() => decodePdf(Buffer.from('hello world').toString('base64'))).toThrow(/không phải PDF/);
    expect(() => decodePdf('')).toThrow(/rỗng/);
    expect(() => decodePdf(Buffer.alloc(11 * 1024 * 1024).toString('base64'))).toThrow(/10 MB/);
    const pdf = makePdf([{ text: lines }]);
    expect(decodePdf(`data:application/pdf;base64,${pdf.toString('base64')}`)).toHaveLength(pdf.length);
    await expect(openPdf(new Uint8Array(Buffer.from('%PDF-1.4 hỏng')))).rejects.toThrow(/Không mở được/);
  });
});

describe('PNG tối giản', () => {
  it('thu nhỏ theo trung bình điểm ảnh, giữ ảnh nhỏ nguyên vẹn', () => {
    const img = { width: 4, height: 2, data: new Uint8Array(4 * 2 * 4).fill(200) };
    expect(downscale(img, 10)).toBe(img);
    const small = downscale(img, 2);
    expect([small.width, small.height, small.data[0]]).toEqual([2, 1, 200]);
  });

  it('mã hoá PNG RGB hợp lệ, nền trong suốt thành trắng', () => {
    const png = encodePng({ width: 2, height: 1, data: new Uint8Array([255, 0, 0, 255, 0, 0, 0, 0]) });
    expect(png.subarray(0, 8)).toEqual(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
    expect(png.subarray(12, 16).toString()).toBe('IHDR');
    const raw = inflateSync(png.subarray(41, 41 + png.readUInt32BE(33)));
    expect([...raw]).toEqual([0, 255, 0, 0, 255, 255, 255]);
  });
});

/** PDF giả: trang 1–N; `text` = trang có chữ, còn lại là trang ảnh. */
function fakeDoc(pages: number, textPages: number[] = []): PdfDocument {
  return {
    pages: Array.from({ length: pages }, (_, i) => ({
      page: i + 1,
      markdown: textPages.includes(i + 1) ? `Chữ trang ${i + 1}` : '',
      hasImage: !textPages.includes(i + 1),
    })),
    pageImage: async (page) => `data:image/png;base64,P${page}`,
  };
}

function setup(doc: PdfDocument, reply: (page: number) => unknown, maxOcrPages = 15) {
  const callModel = vi.fn(async (input: { images?: string[] }) => {
    const page = Number(input.images![0]!.split(',P')[1]);
    const r = reply(page);
    if (r instanceof Error) throw r;
    return r as { markdown: string };
  });
  const service = createPdfMarkdownService({
    core: { assertEnabled: vi.fn(), callModel: callModel as never },
    visionModel: 'vision-x',
    maxOcrPages,
    open: async () => doc,
  });
  return { service, callModel };
}
const PDF = { fileName: 'a.pdf', contentBase64: Buffer.from('%PDF-1.4 giả').toString('base64') };

describe('PDF → Markdown', () => {
  it('ghép trang chữ và trang ảnh OCR theo thứ tự, dùng model đọc ảnh, bỏ trang ảnh không có chữ', async () => {
    const { service, callModel } = setup(fakeDoc(4, [2]), (p) => ({ markdown: p === 3 ? '' : `# Ảnh ${p}` }));
    const r = await service.toMarkdown(1, PDF);
    expect(r.markdown).toBe(
      '## Trang 1 (đọc từ ảnh)\n\n# Ảnh 1\n\n## Trang 2\n\nChữ trang 2\n\n## Trang 4 (đọc từ ảnh)\n\n# Ảnh 4',
    );
    expect(r).toMatchObject({
      pages: 4,
      textPages: [2],
      ocrPages: [1, 4],
      emptyPages: [3],
      skippedPages: [],
    });
    expect(r.warnings).toEqual(['Trang 1, 4 đọc từ ảnh: kiểm kỹ số liệu.']);
    expect(callModel.mock.calls[0]![0]).toMatchObject({ feature: 'AIR_OCR', model: 'vision-x' });
  });

  it('giới hạn số trang OCR và báo trang chưa đọc', async () => {
    const { service, callModel } = setup(fakeDoc(5), (p) => ({ markdown: `T${p}` }), 2);
    const r = await service.toMarkdown(1, PDF);
    expect(callModel).toHaveBeenCalledTimes(2);
    expect(r.skippedPages).toEqual([3, 4, 5]);
    expect(r.warnings).toContain('Chỉ đọc ảnh 2 trang đầu; trang 3–5 chưa đọc.');
  });

  it('trang OCR lỗi không làm hỏng cả file; hết hạn mức thì dừng OCR', async () => {
    const failing = setup(fakeDoc(3), (p) => (p === 2 ? new UpstreamError('x') : { markdown: `T${p}` }));
    const r1 = await failing.service.toMarkdown(1, PDF);
    expect(r1.ocrPages).toEqual([1, 3]);
    expect(r1.warnings).toContain('Không đọc được ảnh trang 2.');

    const budget = setup(fakeDoc(6), (p) =>
      p === 1 ? new TooManyRequestsError('hết') : { markdown: `T${p}` },
    );
    const r2 = await budget.service.toMarkdown(1, PDF);
    expect(budget.callModel).toHaveBeenCalledTimes(3); // lô đầu 3 trang, không chạy lô sau
    expect(r2.skippedPages).toEqual([1, 4, 5, 6]);
    expect(r2.warnings).toContain('Đã hết hạn mức AI hôm nay: một số trang ảnh chưa đọc.');
  });

  it('nhớ kết quả đọc trọn vẹn theo nội dung file; có trang lỗi thì lần sau đọc lại', async () => {
    const ok = setup(fakeDoc(2), (p) => ({ markdown: `T${p}` }));
    await ok.service.toMarkdown(1, PDF);
    const again = await ok.service.toMarkdown(1, { ...PDF, fileName: 'ten-khac.pdf' });
    expect(again).toMatchObject({ cached: true, fileName: 'ten-khac.pdf', ocrPages: [1, 2] });
    expect(ok.callModel).toHaveBeenCalledTimes(2);

    const bad = setup(fakeDoc(1), () => new UpstreamError('x'));
    await bad.service.toMarkdown(1, PDF);
    await bad.service.toMarkdown(1, PDF);
    expect(bad.callModel).toHaveBeenCalledTimes(2);
  });

  it('ghi danh sách trang gọn', () => {
    expect(pageList([1, 2, 3, 5, 7, 8])).toBe('1–3, 5, 7–8');
  });
});
