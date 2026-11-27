import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { draftCasesFromRated } from './qa-feedback-cases.js';
import {
  formatSummary,
  percentile,
  QaCaseFileSchema,
  QaCaseSchema,
  scoreCase,
  summarize,
  type AskOutcome,
  type QaCase,
} from './qa-eval.js';

const answerCase = QaCaseSchema.parse({
  id: 'gala',
  question: 'Furama có bắt buộc Gala dinner đêm 24/12 không?',
  expect: {
    notFound: false,
    answerContains: ['gala', '2.500.000', 'dưới 6 tuổi'],
    sources: [{ sourceType: 'CONTRACT_DOC', sourceId: 14, page: 4 }],
  },
});
const trapCase = QaCaseSchema.parse({
  id: 'pet',
  question: 'Có cho mang chó không?',
  expect: { notFound: true },
});

const outcome = (over: Partial<AskOutcome> = {}): AskOutcome => ({
  answer: 'Có. Gala dinner bắt buộc, 2,500,000 VND/khách, trẻ dưới 6 tuổi miễn phí [1].',
  notFound: false,
  intent: 'POLICY',
  citations: [{ sourceType: 'CONTRACT_DOC', sourceId: 14, page: 4 }],
  ...over,
});

describe('chấm từng câu (BE-AQA-07)', () => {
  it('đúng khi đủ các ý (bỏ dấu, khác cách viết số) và trích dẫn trúng nguồn + trang', () => {
    expect(scoreCase(answerCase, outcome(), 1200)).toEqual({
      id: 'gala',
      trap: false,
      latencyMs: 1200,
      answerCorrect: true,
      citationCorrect: true,
      missing: [],
    });
  });

  it('thiếu ý → sai và liệt kê ý thiếu; trích dẫn sai trang → trích dẫn sai', () => {
    const r = scoreCase(
      answerCase,
      outcome({ answer: 'Có gala [1].', citations: [{ sourceType: 'CONTRACT_DOC', sourceId: 14, page: 5 }] }),
      900,
    );
    expect(r).toMatchObject({
      answerCorrect: false,
      citationCorrect: false,
      missing: ['2.500.000', 'dưới 6 tuổi'],
    });
  });

  it('câu bẫy: đúng khi notFound; câu thường mà notFound → sai cả hai', () => {
    expect(scoreCase(trapCase, outcome({ notFound: true, citations: [] }), 500)).toMatchObject({
      trap: true,
      answerCorrect: true,
      citationCorrect: null,
    });
    expect(scoreCase(trapCase, outcome(), 500).answerCorrect).toBe(false);
    expect(scoreCase(answerCase, outcome({ notFound: true, citations: [] }), 500)).toMatchObject({
      answerCorrect: false,
      citationCorrect: false,
    });
  });
});

describe('tổng hợp so với mục tiêu §8', () => {
  it('đạt khi mọi chỉ số đạt; câu lỗi tính là sai và làm bộ không đạt', () => {
    const good = [
      scoreCase(answerCase, outcome(), 1000),
      scoreCase({ ...answerCase, id: 'b' }, outcome(), 2000),
      scoreCase(trapCase, outcome({ notFound: true, citations: [] }), 800),
    ];
    const s = summarize(good);
    expect(s).toMatchObject({ total: 3, errors: 0, passed: true, failedTargets: [] });
    expect(s.answerAccuracy).toEqual({ value: 1, n: 3 });
    expect(s.citationAccuracy).toEqual({ value: 1, n: 2 });
    expect(s.notFoundAccuracy).toEqual({ value: 1, n: 1 });

    const withError = summarize([...good, scoreCase({ ...answerCase, id: 'c' }, null, 30000, 'timeout')]);
    expect(withError.answerAccuracy).toEqual({ value: 0.75, n: 4 });
    expect(withError.citationAccuracy).toEqual({ value: 2 / 3, n: 3 });
    expect(withError.failedTargets).toEqual(['answerAccuracy', 'citationAccuracy', 'errors']);
    expect(formatSummary(withError)).toContain('CHƯA ĐẠT');
  });

  it('p95 chậm hoặc không có câu bẫy → không đạt', () => {
    const slow = summarize([scoreCase(answerCase, outcome(), 7000)]);
    expect(slow.failedTargets).toEqual(['notFoundAccuracy', 'p95LatencyMs']);
    expect(percentile([1, 2, 3, 4, 5, 6, 7, 8, 9, 10], 95)).toBe(10);
    expect(percentile([], 95)).toBe(0);
  });
});

describe('định dạng bộ câu hỏi', () => {
  it('examples.json đúng định dạng (3 câu, có câu bẫy)', () => {
    const cases = QaCaseFileSchema.parse(JSON.parse(readFileSync('test/ai-eval/qa/examples.json', 'utf8')));
    expect(cases.map((c) => c.id)).toEqual(['vi-du-dieu-kien', 'vi-du-gia', 'vi-du-cau-bay']);
    expect(cases.filter((c) => c.expect.notFound)).toHaveLength(1);
  });

  it('bản nháp từ 👎 (draft: true) bị từ chối cho tới khi nhóm điền đáp án và bỏ draft', () => {
    const [draft] = draftCasesFromRated([
      {
        id: 41,
        question: 'Sea Pearl huỷ phòng trước mấy ngày?',
        answer: 'Không có trong tài liệu đã lưu.',
        notFound: true,
        rating: -1,
        ratingComment: 'Điều khoản ở phụ lục 2',
        scope: { supplierId: 9, quotationId: null, other: 'x' },
        createdAt: new Date('2026-11-20T02:00:00Z'),
      },
    ]);
    expect(draft).toMatchObject({
      id: 'feedback-41',
      scope: { supplierId: 9 },
      expect: { notFound: false, answerContains: [], sources: [] },
      draft: true,
      previousAnswer: 'Không có trong tài liệu đã lưu.',
      feedback: 'Điều khoản ở phụ lục 2',
    });
    expect(draft!.note).toContain('👎 ngày 2026-11-20');
    expect(QaCaseSchema.safeParse(draft).success).toBe(false);
    const { draft: _d, previousAnswer: _p, feedback: _f, ...filled } = draft!;
    const ready: QaCase = {
      ...filled,
      expect: { notFound: false, answerContains: ['14 ngày'], sources: [] },
    };
    expect(QaCaseSchema.safeParse(ready).success).toBe(true);
  });

  it('câu trùng nội dung chỉ xuất một lần', () => {
    const row = {
      id: 1,
      question: 'Gala?',
      answer: 'a',
      notFound: false,
      rating: -1,
      ratingComment: null,
      scope: {},
      createdAt: '2026-11-20',
    };
    expect(draftCasesFromRated([row, { ...row, id: 2, question: ' gala? ' }])).toHaveLength(1);
  });
});
