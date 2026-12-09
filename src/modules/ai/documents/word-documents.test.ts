import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import { makePdf } from '../../../../test/helpers/pdf-fixtures.js';
import { decodeDocument, wordToText } from './document-file.js';
import { createDocumentMarkdownService } from './document-markdown.service.js';
import { docToText } from './word-doc.js';
import { docxToText } from './word-docx.js';

/** File mẫu do Microsoft Word tạo (nội dung tự soạn): tiêu đề tiếng Trung, mũi tên Wingdings, bảng, liên kết. */
const DOC = readFileSync('test/fixtures/ai/itinerary.doc');
const DOCX = readFileSync('test/fixtures/ai/itinerary.docx');
const b64 = (b: Buffer) => b.toString('base64');

describe('đọc file Word', () => {
  it('.doc (Word 97–2003): đoạn theo dòng, bảng thành "ô | ô", bỏ mã trường liên kết', () => {
    expect(docToText(DOC)).toBe(
      [
        '北越沙壩5日 Sa Pa 5 ngày',
        '第1天 高雄(河內', // ký tự Wingdings lưu là "(" trong .doc — giống Word xuất chữ
        '航班 | 起飛 | 到達',
        'VN-587 | 08:40 | 10:25',
        '網站 vietnamairlines.com',
      ].join('\n'),
    );
  });

  it('.docx: như .doc, ký tự font ký hiệu thành mũi tên', () => {
    expect(docxToText(DOCX)).toBe(
      [
        '北越沙壩5日 Sa Pa 5 ngày',
        '第1天 高雄→河內',
        '航班 | 起飛 | 到達',
        'VN-587 | 08:40 | 10:25',
        '網站 vietnamairlines.com',
      ].join('\n'),
    );
  });

  it('nhận loại theo nội dung, không theo đuôi; file lạ/rỗng/quá 30 MB → 422', () => {
    expect(decodeDocument(b64(DOC)).kind).toBe('DOC');
    expect(decodeDocument(b64(DOCX)).kind).toBe('DOCX');
    expect(decodeDocument(`data:application/pdf;base64,${b64(makePdf([{ text: ['x'] }]))}`).kind).toBe('PDF');
    expect(() => decodeDocument(b64(Buffer.from('hello world')))).toThrow(/Chỉ nhận file PDF hoặc Word/);
    expect(() => decodeDocument('')).toThrow(/rỗng/);
    expect(() => decodeDocument(b64(Buffer.alloc(31 * 1024 * 1024)))).toThrow(/30 MB/);
  });

  it('file Word hỏng → 422 câu tiếng Việt', () => {
    const broken = Buffer.concat([DOC.subarray(0, 512), Buffer.alloc(2048)]);
    expect(() => wordToText('DOC', broken)).toThrow(/Không đọc được file Word/);
    const zip = Buffer.concat([DOCX.subarray(0, 30), Buffer.alloc(100)]);
    expect(() => wordToText('DOCX', zip)).toThrow(/Không đọc được file Word/);
  });
});

describe('file Word → Markdown (service)', () => {
  it('lấy chữ trực tiếp, không gọi AI, nhớ theo nội dung file', async () => {
    const callModel = vi.fn();
    const service = createDocumentMarkdownService({
      core: { assertEnabled: vi.fn(), callModel },
      visionModel: 'vision-x',
      maxOcrPages: 15,
    });
    const r = await service.toMarkdown(1, { fileName: 'ct.doc', contentBase64: b64(DOC) });
    expect(r).toMatchObject({ kind: 'DOC', fileName: 'ct.doc', cached: false, ocrPages: [], warnings: [] });
    expect(r.markdown).toContain('航班 | 起飛 | 到達');
    const again = await service.toMarkdown(1, { fileName: 'ban-sao.doc', contentBase64: b64(DOC) });
    expect(again).toMatchObject({ cached: true, fileName: 'ban-sao.doc' });
    expect(callModel).not.toHaveBeenCalled();
  });
});
