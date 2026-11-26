import { openCfb } from './cfb.js';

/**
 * Lấy chữ từ Word 97–2003 (.doc) theo bảng mảnh (piece table, [MS-DOC] §2.4.1): FIB → Clx trong luồng Table →
 * từng mảnh chữ (UTF-16LE hoặc nén cp1252). Ảnh, định dạng bị bỏ; chỉ giữ chữ, đoạn, ô bảng.
 */

/** cp1252 cho mảnh "nén" (1 byte/ký tự): 0x80–0x9F khác Latin-1. */
const CP1252: Record<number, number> = {
  0x80: 0x20ac,
  0x82: 0x201a,
  0x83: 0x0192,
  0x84: 0x201e,
  0x85: 0x2026,
  0x86: 0x2020,
  0x87: 0x2021,
  0x88: 0x02c6,
  0x89: 0x2030,
  0x8a: 0x0160,
  0x8b: 0x2039,
  0x8c: 0x0152,
  0x8e: 0x017d,
  0x91: 0x2018,
  0x92: 0x2019,
  0x93: 0x201c,
  0x94: 0x201d,
  0x95: 0x2022,
  0x96: 0x2013,
  0x97: 0x2014,
  0x98: 0x02dc,
  0x99: 0x2122,
  0x9a: 0x0161,
  0x9b: 0x203a,
  0x9c: 0x0153,
  0x9e: 0x017e,
  0x9f: 0x0178,
};
function compressedText(bytes: Buffer) {
  let out = '';
  for (const b of bytes) out += String.fromCharCode(CP1252[b] ?? b);
  return out;
}

/** Chữ thô của tài liệu chính (gồm ký tự điều khiển Word: \r đoạn, \x07 ô bảng, \x13–\x15 trường). */
export function docRawText(buf: Buffer): string {
  const cfb = openCfb(buf);
  const wordDoc = cfb.stream('WordDocument');
  if (!wordDoc || wordDoc.length < 0x1aa) throw new Error('missing WordDocument stream');
  if (wordDoc.readUInt16LE(0) !== 0xa5ec) throw new Error('bad FIB');
  const flags = wordDoc.readUInt16LE(0x0a);
  if (flags & 0x0100) throw new Error('encrypted');
  const table = cfb.stream(flags & 0x0200 ? '1Table' : '0Table');
  if (!table) throw new Error('missing Table stream');
  const ccpText = wordDoc.readInt32LE(0x4c); // số ký tự của thân tài liệu (không gồm chú thích, header…)
  const fcClx = wordDoc.readUInt32LE(0x1a2);
  const lcbClx = wordDoc.readUInt32LE(0x1a6);
  const clx = table.subarray(fcClx, fcClx + lcbClx);

  // Clx = các Prc (0x01) rồi một Pcdt (0x02) chứa PlcPcd.
  let pos = 0;
  while (pos < clx.length && clx[pos] === 0x01) pos += 3 + clx.readUInt16LE(pos + 1);
  if (clx[pos] !== 0x02) throw new Error('bad Clx');
  const lcb = clx.readUInt32LE(pos + 1);
  const plc = clx.subarray(pos + 5, pos + 5 + lcb);
  const n = (plc.length - 4) / 12; // (n+1) CP 4 byte + n PCD 8 byte
  const parts: string[] = [];
  let taken = 0;
  for (let i = 0; i < n && taken < ccpText; i++) {
    const cpStart = plc.readUInt32LE(i * 4);
    const cpEnd = plc.readUInt32LE((i + 1) * 4);
    const len = Math.min(cpEnd - cpStart, ccpText - taken);
    const fcRaw = plc.readUInt32LE((n + 1) * 4 + i * 8 + 2);
    const compressed = (fcRaw & 0x40000000) !== 0;
    const fc = fcRaw & 0x3fffffff;
    parts.push(
      compressed
        ? compressedText(wordDoc.subarray(fc / 2, fc / 2 + len))
        : wordDoc.subarray(fc, fc + len * 2).toString('utf16le'),
    );
    taken += len;
  }
  return parts.join('');
}

/** Bỏ mã trường (\x13 mã \x14 kết quả \x15 → kết quả), giữ lồng nhau. */
function stripFields(s: string): string {
  let out = '';
  const stack: boolean[] = []; // true = đang ở phần mã (trước \x14)
  for (const ch of s) {
    if (ch === '\x13') stack.push(true);
    else if (ch === '\x14') stack[stack.length - 1] = false;
    else if (ch === '\x15') stack.pop();
    else if (!stack.some(Boolean)) out += ch;
  }
  return out;
}

/**
 * Văn bản Markdown-thô từ .doc: mỗi đoạn một dòng; hàng bảng thành "ô | ô | ô" (cuối ô \x07, cuối hàng \x07\x07).
 * Ảnh/hình vẽ bỏ qua.
 */
/* eslint-disable no-control-regex -- ký tự điều khiển (cuối ô, ngắt dòng…) là dấu đánh dấu của Word, xử lý có chủ đích */
export function docToText(buf: Buffer): string {
  return stripFields(docRawText(buf))
    .replace(/\x07\x07/g, '\n') // hết hàng bảng
    .replace(/\x07/g, ' | ') // hết ô
    .replace(/[\r\x0b\x0c]/g, '\n') // đoạn, xuống dòng, ngắt trang
    .replace(/[\x01\x08]/g, '') // ảnh, hình vẽ neo
    .replace(/[\x00-\x08\x0e-\x1f]/g, '')
    .split('\n')
    .map((l) =>
      l
        .replace(/[ \t\u3000]+/g, ' ')
        .replace(/^( \| )+|( \| )+$/g, '')
        .trim(),
    )
    .filter((l, i, all) => l || (i > 0 && all[i - 1]))
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}
/* eslint-enable no-control-regex */
