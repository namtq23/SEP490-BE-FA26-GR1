import { createHash } from 'node:crypto';

/** Đoạn ~800 token, chồng 100 token (spec BE-AIR §5.5). */
export const CHUNK_TOKENS = 800;
export const CHUNK_OVERLAP_TOKENS = 100;

const CJK = /[぀-ヿ㐀-鿿가-힯豈-﫿]/gu;

/**
 * Ước lượng token không cần tokenizer: chữ Hán/Kana/Hangul ~1 token/ký tự, chữ Latin/Việt ~4 ký tự/token.
 * Chỉ dùng để chia đoạn, sai số vài chục phần trăm vẫn chấp nhận được.
 */
export function estimateTokens(text: string): number {
  const cjk = (text.match(CJK) ?? []).length;
  return cjk + Math.ceil((text.length - cjk) / 4);
}

export const sha256 = (s: string) => createHash('sha256').update(s, 'utf8').digest('hex');

/** Cắt một dòng quá dài thành các mẩu ≤ maxTokens (theo ký tự, ưu tiên cắt ở khoảng trắng). */
function splitLong(line: string, maxTokens: number): string[] {
  const out: string[] = [];
  let rest = line;
  while (estimateTokens(rest) > maxTokens) {
    let end = Math.max(1, Math.floor((rest.length * maxTokens) / estimateTokens(rest)));
    const space = rest.lastIndexOf(' ', end);
    if (space > end * 0.6) end = space;
    out.push(rest.slice(0, end).trim());
    rest = rest.slice(end).trim();
  }
  if (rest) out.push(rest);
  return out;
}

/**
 * Chia văn bản theo dòng thành các đoạn ≤ maxTokens; đoạn sau lặp lại các dòng cuối của đoạn trước
 * (≈ overlapTokens) để không mất ngữ cảnh ở chỗ cắt.
 */
export function chunkText(
  text: string,
  maxTokens = CHUNK_TOKENS,
  overlapTokens = CHUNK_OVERLAP_TOKENS,
): string[] {
  const lines = text
    .split(/\r?\n/)
    .map((l) => l.trimEnd())
    .flatMap((l) => (l.trim() ? splitLong(l, maxTokens - overlapTokens) : []));
  const chunks: string[] = [];
  let cur: string[] = [];
  let curTokens = 0;
  for (const line of lines) {
    const t = estimateTokens(line) + 1;
    if (cur.length && curTokens + t > maxTokens) {
      chunks.push(cur.join('\n'));
      const tail: string[] = [];
      let tailTokens = 0;
      for (let i = cur.length - 1; i >= 0; i--) {
        const lt = estimateTokens(cur[i]!) + 1;
        if (tailTokens + lt > overlapTokens) break;
        tail.unshift(cur[i]!);
        tailTokens += lt;
      }
      cur = tail;
      curTokens = tailTokens;
    }
    cur.push(line);
    curTokens += t;
  }
  if (cur.length) chunks.push(cur.join('\n'));
  return chunks;
}
