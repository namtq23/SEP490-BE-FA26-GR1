import { inflateRawSync } from 'node:zlib';

/** Word 2007+ (.docx) là file zip; lấy chữ từ word/document.xml. Không dùng thư viện ngoài. */
export const isZip = (buf: Buffer) => buf.length > 4 && buf.readUInt32LE(0) === 0x04034b50;

/** Đọc một file trong zip theo tên (qua central directory; hỗ trợ lưu thẳng và deflate). */
export function zipEntry(buf: Buffer, name: string): Buffer | undefined {
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 65_557); i--)
    if (buf.readUInt32LE(i) === 0x06054b50) {
      eocd = i;
      break;
    }
  if (eocd < 0) throw new Error('bad zip');
  const count = buf.readUInt16LE(eocd + 10);
  let p = buf.readUInt32LE(eocd + 16);
  for (let i = 0; i < count && p + 46 <= buf.length; i++) {
    if (buf.readUInt32LE(p) !== 0x02014b50) break;
    const method = buf.readUInt16LE(p + 10);
    const compressed = buf.readUInt32LE(p + 20);
    const nameLen = buf.readUInt16LE(p + 28);
    const extraLen = buf.readUInt16LE(p + 30);
    const commentLen = buf.readUInt16LE(p + 32);
    const local = buf.readUInt32LE(p + 42);
    const entryName = buf.subarray(p + 46, p + 46 + nameLen).toString('utf8');
    if (entryName === name) {
      const start = local + 30 + buf.readUInt16LE(local + 26) + buf.readUInt16LE(local + 28);
      const data = buf.subarray(start, start + compressed);
      if (method === 0) return Buffer.from(data);
      if (method === 8) return inflateRawSync(data);
      throw new Error(`zip method ${method}`);
    }
    p += 46 + nameLen + extraLen + commentLen;
  }
  return undefined;
}

const XML_ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
const unescapeXml = (s: string) =>
  s.replace(/&(#x[0-9a-f]+|#\d+|\w+);/gi, (m, e: string) =>
    e[0] === '#'
      ? String.fromCodePoint(e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : Number(e.slice(1)))
      : (XML_ENTITIES[e] ?? m),
  );

/** Chữ của document.xml: mỗi đoạn một dòng; hàng bảng thành "ô | ô | ô". */
export function docxToText(buf: Buffer): string {
  const xml = zipEntry(buf, 'word/document.xml');
  if (!xml) throw new Error('missing word/document.xml');
  const lines: string[] = [];
  let para = '';
  let cells: string[] | null = null;
  let cellParas: string[] = [];
  const endPara = () => {
    if (cells) cellParas.push(para.trim());
    else lines.push(para.trim());
    para = '';
  };
  const tags = /<(\/?)w:(p|t|tab|br|cr|sym|tr|tc)\b[^>]*?(\/?)>|([^<]+)/g;
  let inText = false;
  for (const m of xml.toString('utf8').matchAll(tags)) {
    const [, close, tag, selfClose, text] = m;
    if (text !== undefined) {
      if (inText) para += unescapeXml(text);
      continue;
    }
    if (tag === 't') inText = !close && !selfClose;
    else if (tag === 'tab' && !close) para += ' ';
    // Ký tự font ký hiệu (Wingdings…) — trong lịch trình gần như luôn là mũi tên giữa các điểm.
    else if (tag === 'sym' && !close) para += '→';
    else if ((tag === 'br' || tag === 'cr') && !close) para += '\n';
    else if (tag === 'p' && (close || selfClose)) endPara();
    else if (tag === 'tr') {
      if (!close) cells = [];
      else if (cells) {
        lines.push(cells.filter(Boolean).join(' | '));
        cells = null;
      }
    } else if (tag === 'tc' && close && cells) {
      cells.push(cellParas.filter(Boolean).join(' '));
      cellParas = [];
    }
  }
  return lines
    .join('\n')
    .replace(/[ \t\u3000]+/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}
