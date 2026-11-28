import type { KnowledgeSourceType } from '../knowledge.types.js';
import type { SearchHit } from '../knowledge.service.js';
import type { AskIntent, ModelAnswer } from './ask-prompts.js';

/** Loại nguồn tìm theo ý định (spec BE-AQA §5 bước 4). */
export const SOURCES_BY_INTENT: Record<Exclude<AskIntent, 'OUT_OF_SCOPE'>, KnowledgeSourceType[]> = {
  POLICY: ['CONTRACT_DOC', 'ADDENDUM_DOC', 'PRICE_SHEET_DOC', 'SERVICE_CONDITION'],
  PRICE_FACT: ['CONTRACT_DOC', 'ADDENDUM_DOC', 'PRICE_SHEET_DOC', 'SERVICE_CONDITION'],
  VISA: ['VISA_NOTE', 'SERVICE_CONDITION', 'CONTRACT_DOC'],
  QUALITY: ['SURVEY_NOTE', 'FEEDBACK_COMMENT'],
};

const FILE_SOURCES = new Set(['CONTRACT_DOC', 'ADDENDUM_DOC', 'PRICE_SHEET_DOC']);

export type OpenTarget =
  | { kind: 'DOCUMENT'; sourceType: string; sourceId: number; page: number | null }
  | { kind: 'PRICE'; servicePriceId: number }
  | { kind: 'RULE'; ruleId: number }
  | { kind: 'RECORD'; sourceType: string; sourceId: number };

/** Một nguồn đưa vào model, đánh số [n] theo thứ tự. */
export interface AskSource {
  n: number;
  sourceType: string;
  sourceId: number;
  /** Đoạn trong knowledge_chunk; null với nguồn từ tool (Kho giá, quy tắc). */
  chunkId: number | null;
  tool: string | null;
  title: string;
  page: number | null;
  content: string;
  /** Ngày bắt đầu hiệu lực (đoạn tài liệu); nguồn tool không có. */
  validFrom?: string | null;
  validTo: string | null;
  expired: boolean;
  /** NCC chưa có đoạn hiệu lực đúng ngày hỏi — đoạn này lấy ở khoảng hiệu lực khác (ask-retrieval). */
  outsideDate?: boolean;
  ocr: boolean;
  open: OpenTarget;
}

/** Nguồn có cấu trúc (kết quả tool) trước khi đánh số. */
export type ToolSource = Omit<AskSource, 'n' | 'chunkId' | 'page' | 'ocr' | 'expired'> & { tool: string };

const meta = (h: SearchHit) => (h.metadata ?? {}) as Record<string, unknown>;
const num = (v: unknown) => (typeof v === 'number' ? v : null);
const str = (v: unknown) => (typeof v === 'string' ? v : null);

function openOf(h: SearchHit): OpenTarget {
  const m = meta(h);
  if (FILE_SOURCES.has(h.sourceType))
    return { kind: 'DOCUMENT', sourceType: h.sourceType, sourceId: h.sourceId, page: num(m.page) };
  if (h.sourceType === 'SERVICE_CONDITION') return { kind: 'PRICE', servicePriceId: h.sourceId };
  return { kind: 'RECORD', sourceType: h.sourceType, sourceId: h.sourceId };
}

/**
 * Giữ tối đa k đoạn theo thứ hạng liên quan, mỗi NCC tối đa `perSupplier` đoạn: hỏi trong báo giá nhiều NCC thì
 * một NCC (vd khách sạn có 12 giá cùng điều kiện) không chiếm hết chỗ của NCC khác. Đoạn không gắn NCC không giới hạn.
 */
export function capPerSupplier(hits: SearchHit[], k: number, perSupplier = 3): SearchHit[] {
  const used = new Map<string, number>();
  const out: SearchHit[] = [];
  for (const h of hits) {
    if (out.length >= k) break;
    const key = meta(h).supplierId;
    if (key == null) {
      out.push(h);
      continue;
    }
    const n = used.get(String(key)) ?? 0;
    if (n >= perSupplier) continue;
    used.set(String(key), n + 1);
    out.push(h);
  }
  return out;
}

/** Đánh số: đoạn tìm được trước, nguồn tool sau. */
export function numberSources(hits: SearchHit[], tools: ToolSource[]): AskSource[] {
  const fromHits: AskSource[] = hits.map((h, i) => {
    const m = meta(h);
    return {
      n: i + 1,
      sourceType: h.sourceType,
      sourceId: h.sourceId,
      chunkId: h.id,
      tool: null,
      title: h.title,
      page: num(m.page),
      content: h.content,
      validFrom: str(m.validFrom),
      validTo: str(m.validTo),
      expired: m.expired === true,
      ocr: m.ocr === true,
      open: openOf(h),
    };
  });
  const fromTools: AskSource[] = tools.map((t, i) => ({
    ...t,
    n: hits.length + i + 1,
    chunkId: null,
    page: null,
    expired: false,
    ocr: false,
  }));
  return [...fromHits, ...fromTools];
}

/** Phần "NGUỒN" gửi model: số, tiêu đề, trang, hiệu lực, nội dung. */
export function formatSources(sources: AskSource[]): string {
  return sources
    .map((s) => {
      const head = [`[${s.n}] ${s.title}`];
      if (s.page) head.push(`trang ${s.page}`);
      if (s.validFrom || s.validTo)
        head.push(
          `hiệu lực${s.validFrom ? ` từ ${s.validFrom}` : ''}${s.validTo ? ` đến ${s.validTo}` : ''}${s.expired ? ' (hết hiệu lực)' : ''}`,
        );
      if (s.outsideDate) head.push('ngoài ngày hỏi');
      if (s.ocr) head.push('trích từ bản scan');
      return `${head.join(' · ')}\n${s.content.trim()}`;
    })
    .join('\n\n---\n\n');
}

export interface AskCitation {
  n: number;
  sourceType: string;
  sourceId: number;
  chunkId: number | null;
  tool: string | null;
  title: string;
  page: number | null;
  quote: string;
  validTo: string | null;
  ocr: boolean;
  open: OpenTarget;
}

/**
 * Gắn trích dẫn của model vào nguồn thật. Trích dẫn trỏ số không có trong danh sách bị bỏ; câu trích và số tiền
 * được hậu kiểm tiếp ở citation-guard.
 */
export function attachCitations(answer: ModelAnswer, sources: AskSource[]): AskCitation[] {
  const byN = new Map(sources.map((s) => [s.n, s]));
  const seen = new Set<number>();
  const out: AskCitation[] = [];
  for (const c of answer.citations) {
    const s = byN.get(c.n);
    if (!s || seen.has(c.n)) continue;
    seen.add(c.n);
    out.push({
      n: s.n,
      sourceType: s.sourceType,
      sourceId: s.sourceId,
      chunkId: s.chunkId,
      tool: s.tool,
      title: s.title,
      page: s.page,
      quote: c.quote.slice(0, 500),
      validTo: s.validTo,
      ocr: s.ocr,
      open: s.open,
    });
  }
  return out.sort((a, b) => a.n - b.n);
}

/** Đếm nguồn theo loại cho trường `searched`. */
export function countBySource(sources: AskSource[]): Record<string, number> {
  const out: Record<string, number> = {};
  for (const s of sources) out[s.sourceType] = (out[s.sourceType] ?? 0) + 1;
  return out;
}
