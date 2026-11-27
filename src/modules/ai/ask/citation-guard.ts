import type { AskCitation, AskSource } from './ask-sources.js';

/**
 * Hậu kiểm câu trả lời ở BE, không dùng model (spec BE-AQA §5 bước 6, task BE-AQA-05):
 *  - trích dẫn phải trỏ tới nguồn đã đưa vào và câu trích phải có trong nguồn đó (so khớp gần đúng sau khi bỏ dấu,
 *    dấu câu và khoảng trắng); sai thì bỏ;
 *  - số tiền trong câu trả lời phải xuất hiện trong nguồn (đoạn tài liệu hoặc Kho giá/quy tắc), không thì cảnh báo.
 */

/** Bỏ dấu tiếng Việt, đ → d, chữ thường, mọi ký tự không phải chữ/số thành một khoảng trắng. */
export function normalizeText(s: string): string {
  return s
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .replace(/[đĐ]/g, 'd')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
}

/** Câu trích ngắn hơn số ký tự này (sau chuẩn hoá) không đủ để chứng minh gì → không nhận. */
const MIN_QUOTE_CHARS = 8;
/** Câu trích dài bị model sửa nhẹ: nhận nếu ≥ 90% từ (tính cả lặp) có trong nguồn và có ≥ 6 từ. */
const FUZZY_MIN_TOKENS = 6;
const FUZZY_COVERAGE = 0.9;

/** Câu trích có trong nội dung nguồn? Dấu "…"/"..." tách câu trích thành nhiều phần, phần nào cũng phải có. */
export function quoteFound(quote: string, content: string): boolean {
  const hay = ` ${normalizeText(content)} `;
  const parts = quote
    .split(/…|\.{3}/)
    .map(normalizeText)
    .filter(Boolean);
  if (!parts.length || parts.join(' ').length < MIN_QUOTE_CHARS) return false;
  if (parts.every((p) => hay.includes(` ${p} `) || hay.includes(p))) return true;
  const tokens = parts.join(' ').split(' ');
  if (tokens.length < FUZZY_MIN_TOKENS) return false;
  const pool = new Map<string, number>();
  for (const t of hay.trim().split(' ')) pool.set(t, (pool.get(t) ?? 0) + 1);
  let hit = 0;
  for (const t of tokens) {
    const n = pool.get(t) ?? 0;
    if (n > 0) {
      hit++;
      pool.set(t, n - 1);
    }
  }
  return hit / tokens.length >= FUZZY_COVERAGE;
}

/** Giữ trích dẫn có câu trích thật sự nằm trong nguồn của nó. */
export function verifyCitations(citations: AskCitation[], sources: AskSource[]): AskCitation[] {
  const byN = new Map(sources.map((s) => [s.n, s]));
  return citations.filter((c) => {
    const s = byN.get(c.n);
    return !!s && s.chunkId === c.chunkId && quoteFound(c.quote, `${s.title}\n${s.content}`);
  });
}

/** Bỏ các dấu [n] trỏ tới trích dẫn đã bị loại (giữ [n] hợp lệ). */
export function stripInvalidMarkers(answer: string, citations: AskCitation[]): string {
  const valid = new Set(citations.map((c) => c.n));
  return answer
    .replace(/\s*\[(\d+)\]/g, (m, n: string) => (valid.has(Number(n)) ? m : ''))
    .replace(/[ \t]+([.,;:])/g, '$1')
    .trim();
}

// ---------------- Số tiền ----------------

const CURRENCY_AFTER =
  /^\s*(₫|đ\b|đồng|vnd|usd|us\$|\$|eur|€|cny|rmb|¥|nhân dân tệ|krw|₩|won|%|triệu|tr\b|nghìn|ngàn|k\b)/iu;
const CURRENCY_BEFORE = /(₫|vnd|usd|us\$|\$|eur|€|cny|rmb|¥|krw|₩)\s*$/iu;
const MULTIPLIER: [RegExp, number][] = [
  [/^\s*(triệu|tr\b)/iu, 1_000_000],
  [/^\s*(nghìn|ngàn|k\b)/iu, 1_000],
];
const NUMBER = /\d+(?:[.,]\d+)*(?:\s\d{3}(?![.,]?\d))*/g;

/** "2.500.000" / "2,500,000" / "2 500 000" → 2500000; "176,4" / "176.40" → 176.4; "1.500" → 1500. */
export function parseAmount(raw: string): number {
  const s = raw.replace(/\s/g, '');
  if (/^\d{1,3}([.,]\d{3})+$/.test(s)) return Number(s.replace(/[.,]/g, ''));
  const m = /^(\d{1,3}(?:([.,])\d{3})+)([.,])(\d{1,2})$/.exec(s);
  if (m && m[2] !== m[3]) return Number(`${m[1]!.replace(/[.,]/g, '')}.${m[4]}`);
  if (/^\d+[.,]\d{1,2}$/.test(s)) return Number(s.replace(',', '.'));
  return Number(s.replace(/[.,]/g, ''));
}

interface FoundNumber {
  raw: string;
  value: number;
  money: boolean;
}

function numbersIn(text: string): FoundNumber[] {
  const out: FoundNumber[] = [];
  for (const m of text.matchAll(NUMBER)) {
    const raw = m[0].trim();
    const start = m.index ?? 0;
    const before = text.slice(Math.max(0, start - 6), start);
    const after = text.slice(start + m[0].length, start + m[0].length + 14);
    if (/\[$/.test(before) && /^\]/.test(after)) continue; // dấu trích dẫn [n]
    if (/[/-]$/.test(before) || /^[/-]\d/.test(after)) continue; // ngày 24/12, 2026-12-24
    const grouped = /^\d{1,3}([.,\s]\d{3})+([.,]\d{1,2})?$/.test(raw);
    const money = grouped || CURRENCY_AFTER.test(after) || CURRENCY_BEFORE.test(before);
    let value = parseAmount(raw);
    const mult = MULTIPLIER.find(([re]) => re.test(after));
    if (mult) value *= mult[1];
    if (Number.isFinite(value)) out.push({ raw, value, money });
  }
  return out;
}

const same = (a: number, b: number) => Math.abs(a - b) <= Math.max(1e-6, Math.abs(b) * 1e-9);

/**
 * Số tiền (có tiền tệ/đơn vị đi kèm hoặc viết có phân cách hàng nghìn) trong câu trả lời mà không có trong
 * bất kỳ nguồn nào đã đưa vào → trả về để gắn cảnh báo `unverifiedNumbers`.
 */
export function unverifiedAmounts(answer: string, sources: AskSource[]): string[] {
  const known = sources.flatMap((s) => numbersIn(`${s.title}\n${s.content}`).map((n) => n.value));
  return [
    ...new Set(
      numbersIn(answer)
        .filter((n) => n.money && !known.some((k) => same(n.value, k)))
        .map((n) => n.raw),
    ),
  ];
}
