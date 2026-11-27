import type { QaCase } from './qa-eval.js';

export interface RatedMessageRow {
  id: number;
  question: string;
  answer: string;
  notFound: boolean;
  rating: number | null;
  ratingComment: string | null;
  scope: unknown;
  createdAt: Date | string;
}

/** Bản nháp câu đánh giá: `expect` để trống cho nhóm điền đáp án đúng trước khi đưa vào bộ đánh giá. */
export type DraftQaCase = Omit<QaCase, 'draft'> & {
  draft: true;
  previousAnswer: string;
  feedback: string | null;
};

const SCOPE_KEYS = ['quotationId', 'quotationItemId', 'supplierId', 'date', 'includeExpired'] as const;

function pickScope(scope: unknown): QaCase['scope'] {
  if (!scope || typeof scope !== 'object') return undefined;
  const src = scope as Record<string, unknown>;
  const out: Record<string, unknown> = {};
  for (const k of SCOPE_KEYS) if (src[k] != null) out[k] = src[k];
  return Object.keys(out).length ? (out as QaCase['scope']) : undefined;
}

/**
 * Câu bị 👎 (kèm góp ý) → bản nháp câu đánh giá (spec BE-AQA §8: câu bị 👎 được bổ sung vào bộ đánh giá hằng
 * tháng). Không tự đoán đáp án: `expect.answerContains` và `expect.sources` để trống, nhóm điền rồi bỏ `draft`.
 */
export function draftCasesFromRated(rows: RatedMessageRow[]): DraftQaCase[] {
  const seen = new Set<string>();
  const out: DraftQaCase[] = [];
  for (const r of rows) {
    const key = r.question.trim().toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    const scope = pickScope(r.scope);
    out.push({
      id: `feedback-${r.id}`,
      question: r.question,
      ...(scope ? { scope } : {}),
      expect: { notFound: false, answerContains: [], sources: [] },
      note: `Từ câu bị chấm ${r.rating === -1 ? '👎' : '👍'} ngày ${String(r.createdAt instanceof Date ? r.createdAt.toISOString() : r.createdAt).slice(0, 10)}`,
      draft: true,
      previousAnswer: r.answer,
      feedback: r.ratingComment,
    });
  }
  return out;
}
