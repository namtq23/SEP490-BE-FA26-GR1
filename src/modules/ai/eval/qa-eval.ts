import { z } from 'zod';
import { normalizeText } from '../ask/citation-guard.js';

/**
 * BE-AQA-07 — bộ đánh giá offline hỏi đáp tài liệu (spec BE-AQA §8). Phần thuần: định dạng câu hỏi có đáp án,
 * chấm từng câu và tổng hợp chỉ số so với mục tiêu. Bộ chạy (gọi model thật) ở test/ai-eval/run.ts.
 */

/** Mục tiêu trước khi bật cho saler (spec BE-AQA §8). */
export const QA_TARGETS = {
  answerAccuracy: 0.85,
  citationAccuracy: 0.9,
  notFoundAccuracy: 0.9,
  p95LatencyMs: 6000,
} as const;

const ExpectedSourceSchema = z.object({
  sourceType: z.string(),
  sourceId: z.number().int(),
  /** Có thì trích dẫn phải đúng trang. */
  page: z.number().int().positive().optional(),
});

export const QaCaseSchema = z.object({
  id: z.string().min(1),
  question: z.string().min(3).max(1000),
  /** Phạm vi như body /ai/ask (quotationId / quotationItemId / supplierId / date / includeExpired). */
  scope: z
    .object({
      quotationId: z.number().int().optional(),
      quotationItemId: z.number().int().optional(),
      supplierId: z.number().int().optional(),
      date: z.string().optional(),
      includeExpired: z.boolean().optional(),
    })
    .optional(),
  /** Mã nhân viên hỏi (mặc định theo --user của bộ chạy). */
  user: z.string().optional(),
  expect: z.object({
    /** true = câu "bẫy": tài liệu không có đáp án, phải trả notFound. */
    notFound: z.boolean(),
    /** Các ý bắt buộc có trong câu trả lời (so sau khi bỏ dấu, hoa/thường, dấu câu), vd ["2.500.000", "dưới 6 tuổi"]. */
    answerContains: z.array(z.string().min(1)).default([]),
    /** Nguồn đúng: ít nhất một trích dẫn phải trỏ vào một trong các nguồn này. */
    sources: z.array(ExpectedSourceSchema).default([]),
  }),
  note: z.string().optional(),
  /** Bản nháp từ câu bị 👎 (qa:export-rated) chưa điền đáp án — không được chấm. */
  draft: z.literal(false).optional(),
});
export type QaCase = z.infer<typeof QaCaseSchema>;
export const QaCaseFileSchema = z.array(QaCaseSchema);

/** Phần kết quả /ai/ask cần để chấm. */
export interface AskOutcome {
  answer: string;
  notFound: boolean;
  intent: string;
  citations: { sourceType: string; sourceId: number; page: number | null }[];
}

export interface CaseResult {
  id: string;
  trap: boolean;
  latencyMs: number;
  /** null khi lời gọi lỗi. */
  answerCorrect: boolean | null;
  /** null khi câu không khai báo nguồn đúng, là câu bẫy, hoặc lỗi. */
  citationCorrect: boolean | null;
  missing: string[];
  error?: string;
}

/** "2.500.000" và "2,500,000" cùng chuẩn hoá về chữ số liền để so khớp con số. */
const norm = (s: string) => normalizeText(s).replace(/(\d) (?=\d{3}\b)/g, '$1');

export function scoreCase(c: QaCase, out: AskOutcome | null, latencyMs: number, error?: string): CaseResult {
  const trap = c.expect.notFound;
  if (!out)
    return { id: c.id, trap, latencyMs, answerCorrect: null, citationCorrect: null, missing: [], error };
  if (trap)
    return { id: c.id, trap, latencyMs, answerCorrect: out.notFound, citationCorrect: null, missing: [] };
  const answer = norm(out.answer);
  const missing = c.expect.answerContains.filter((p) => !answer.includes(norm(p)));
  const answerCorrect = !out.notFound && missing.length === 0;
  const citationCorrect = c.expect.sources.length
    ? !out.notFound &&
      out.citations.some((cit) =>
        c.expect.sources.some(
          (s) =>
            s.sourceType === cit.sourceType &&
            s.sourceId === cit.sourceId &&
            (!s.page || s.page === cit.page),
        ),
      )
    : null;
  return { id: c.id, trap, latencyMs, answerCorrect, citationCorrect, missing };
}

export function percentile(values: number[], p: number): number {
  if (!values.length) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1)]!;
}

const rate = (xs: (boolean | null)[]) => {
  const scored = xs.filter((x): x is boolean => x !== null);
  return { value: scored.length ? scored.filter(Boolean).length / scored.length : null, n: scored.length };
};

export interface QaSummary {
  total: number;
  errors: number;
  answerAccuracy: { value: number | null; n: number };
  citationAccuracy: { value: number | null; n: number };
  notFoundAccuracy: { value: number | null; n: number };
  p95LatencyMs: number;
  /** Đạt mọi mục tiêu §8 (và không có câu lỗi). */
  passed: boolean;
  failedTargets: string[];
}

/**
 * Câu trả lời đúng: tính trên mọi câu (câu bẫy đúng khi trả notFound). Trích dẫn đúng: trên câu có khai báo nguồn.
 * "Không tìm thấy" đúng: trên câu bẫy. Câu lỗi tính là sai.
 */
export function summarize(results: CaseResult[]): QaSummary {
  const asWrong = (x: boolean | null, r: CaseResult) => (r.error ? false : x);
  const answerAccuracy = rate(results.map((r) => asWrong(r.answerCorrect, r)));
  const citationAccuracy = rate(results.map((r) => (r.error && !r.trap ? false : r.citationCorrect)));
  const notFoundAccuracy = rate(results.filter((r) => r.trap).map((r) => asWrong(r.answerCorrect, r)));
  const p95LatencyMs = percentile(
    results.filter((r) => !r.error).map((r) => r.latencyMs),
    95,
  );
  const failedTargets: string[] = [];
  const below = (name: string, m: { value: number | null }, target: number) => {
    if (m.value === null || m.value < target) failedTargets.push(name);
  };
  below('answerAccuracy', answerAccuracy, QA_TARGETS.answerAccuracy);
  below('citationAccuracy', citationAccuracy, QA_TARGETS.citationAccuracy);
  below('notFoundAccuracy', notFoundAccuracy, QA_TARGETS.notFoundAccuracy);
  if (p95LatencyMs >= QA_TARGETS.p95LatencyMs) failedTargets.push('p95LatencyMs');
  const errors = results.filter((r) => r.error).length;
  if (errors) failedTargets.push('errors');
  return {
    total: results.length,
    errors,
    answerAccuracy,
    citationAccuracy,
    notFoundAccuracy,
    p95LatencyMs,
    passed: failedTargets.length === 0,
    failedTargets,
  };
}

const pct = (m: { value: number | null; n: number }) =>
  m.value === null ? '—' : `${(m.value * 100).toFixed(1)}% (${m.n} câu)`;

/** Bảng kết quả in ra terminal. */
export function formatSummary(s: QaSummary): string {
  const mark = (name: string) => (s.failedTargets.includes(name) ? '✗' : '✓');
  return [
    `Bộ đánh giá hỏi đáp tài liệu — ${s.total} câu, ${s.errors} lỗi`,
    `${mark('answerAccuracy')} Câu trả lời đúng        ${pct(s.answerAccuracy)}  (mục tiêu ≥ ${QA_TARGETS.answerAccuracy * 100}%)`,
    `${mark('citationAccuracy')} Trích dẫn đúng nguồn    ${pct(s.citationAccuracy)}  (mục tiêu ≥ ${QA_TARGETS.citationAccuracy * 100}%)`,
    `${mark('notFoundAccuracy')} Câu bẫy trả notFound    ${pct(s.notFoundAccuracy)}  (mục tiêu ≥ ${QA_TARGETS.notFoundAccuracy * 100}%)`,
    `${mark('p95LatencyMs')} Thời gian p95           ${(s.p95LatencyMs / 1000).toFixed(2)} s  (mục tiêu < ${QA_TARGETS.p95LatencyMs / 1000} s)`,
    s.passed ? 'ĐẠT mục tiêu §8.' : `CHƯA ĐẠT: ${s.failedTargets.join(', ')}`,
  ].join('\n');
}
