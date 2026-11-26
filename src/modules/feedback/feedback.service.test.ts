import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeDb, fakeTxRunner } from '../../../test/helpers/fakes.js';
import { BusinessRuleError, ForbiddenError, NotFoundError } from '../../shared/errors/index.js';
import { feedbackRepository as repo } from './feedback.repository.js';
import { feedbackSettingsRepository as settingsRepo } from './feedback-settings.repository.js';
import { createFeedbackService } from './feedback.service.js';
import { supplierDocJobs } from '../ai/sources/supplier-doc-jobs.js';

vi.mock('../ai/sources/supplier-doc-jobs.js', () => ({
  supplierDocJobs: {
    contract: vi.fn(async () => {}),
    addendum: vi.fn(async () => {}),
    priceSheet: vi.fn(async () => {}),
    servicePrices: vi.fn(async () => {}),
    beforeDeactivate: vi.fn(async () => {}),
    survey: vi.fn(async () => {}),
    feedback: vi.fn(async () => {}),
    visa: vi.fn(async () => {}),
    visaCountry: vi.fn(async () => {}),
  },
}));

vi.mock('./feedback-settings.repository.js', () => ({
  feedbackSettingsRepository: { listCriteria: vi.fn() },
}));

/** Tiêu chí như trong DB sau migration 0032; HOTEL đặt tắt để kiểm tra lọc. */
const criterion = (id: number, code: string, nameVi: string, isActive = true) => ({
  id,
  code,
  nameVi,
  nameEn: code,
  nameZh: code,
  sortOrder: id,
  isActive,
});
const CRITERIA = [criterion(1, 'GUIDE', 'Hướng dẫn viên'), criterion(2, 'HOTEL', 'Khách sạn', false)];

vi.mock('../group-operations/group-status.repository.js', () => ({
  groupStatusRepository: { sync: vi.fn() },
}));

vi.mock('./feedback.repository.js', () => ({
  feedbackRepository: {
    findQuotation: vi.fn(),
    existingHashes: vi.fn(),
    insertFeedback: vi.fn(),
    insertScores: vi.fn(),
    list: vi.fn(),
    scores: vi.fn(),
  },
}));

const CSV = [
  'Timestamp,[TOUR_CODE] Mã tour,[NAME] Họ tên,[GUIDE] HDV,[HOTEL] KS,[RECOMMEND] 0-10',
  't1,BG-0001,A,5,4,9',
  't2,,B,4,4,8',
  't3,BG-0099,C,5,5,10',
  't4,BG-0001,D,9,5,10',
  't1,BG-0001,A,5,4,9',
].join('\n');

const confirmed = {
  id: 10,
  quotationNumber: 'BG-0001',
  status: 'CONFIRMED',
  createdBy: 7,
  groupId: 30,
  groupStatus: 'AWAITING_FEEDBACK',
};

const setup = () => {
  const tx = fakeTxRunner();
  return { s: createFeedbackService({ db: fakeDb, runInTx: tx.runInTx }), tx };
};

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(repo.findQuotation).mockResolvedValue(confirmed);
  vi.mocked(repo.existingHashes).mockResolvedValue(new Set());
  vi.mocked(repo.insertFeedback).mockResolvedValue({ id: 100 });
  vi.mocked(settingsRepo.listCriteria).mockImplementation(async (_db, activeOnly) =>
    activeOnly ? CRITERIA.filter((c) => c.isActive) : CRITERIA,
  );
});

describe('feedback.service (UC-D04, UC-D06)', () => {
  it('builds form questions from active DB criteria, between the fixed fields', async () => {
    const qs = await setup().s.listQuestions();
    expect(qs.filter((q) => q.kind === 'rating').map((q) => q.code)).toEqual(['GUIDE']);
    expect(qs.filter((q) => q.kind === 'field')).toHaveLength(7);
    expect(qs.map((q) => q.code).slice(0, 4)).toEqual(['TOUR_CODE', 'NAME', 'NATIONALITY', 'GUIDE']);
    expect(qs[3]!.title).toBe('[GUIDE] Hướng dẫn viên / GUIDE / GUIDE');
    expect(qs.at(-1)!.code).toBe('CONSENT');
  });

  it('previews each row status and flags a duplicate repeated within the same file', async () => {
    const p = await setup().s.preview(7, 10, { source: 'GOOGLE_FORM', csvText: CSV });
    expect(p.rows.map((r) => r.status)).toEqual(['ok', 'no_tour_code', 'other_tour', 'invalid', 'duplicate']);
    expect(p.counts).toEqual({ ok: 1, duplicate: 1, noTourCode: 1, otherTour: 1, invalid: 1 });
  });

  it('flags rows already imported earlier as duplicates', async () => {
    // Giả lập DB đã có đúng dòng đầu tiên của file (băm đầu tiên được hỏi tới).
    vi.mocked(repo.existingHashes).mockImplementationOnce(
      async (_db, _q, hashes) => new Set(hashes.slice(0, 1)),
    );
    const p = await setup().s.preview(7, 10, { source: 'GOOGLE_FORM', csvText: CSV });
    expect(p.rows[0]!.status).toBe('duplicate');
    expect(p.rows[1]!.status).toBe('no_tour_code');
  });

  it('imports ok rows plus only the no-tour-code rows the Sale assigned, inside the actor transaction', async () => {
    const { s, tx } = setup();
    const res = await s.import(7, 10, { source: 'GOOGLE_FORM', csvText: CSV, assignRowNumbers: [3] });
    expect(res).toEqual({ imported: 2, skipped: 3 });
    expect(repo.insertFeedback).toHaveBeenCalledTimes(2);
    expect(supplierDocJobs.feedback).toHaveBeenCalledWith(expect.anything(), [100, 100]);
    expect(repo.insertFeedback).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        quotationId: 10,
        groupId: 30,
        source: 'GOOGLE_FORM',
        importedBy: 7,
        respondentName: 'A',
      }),
    );
    expect(repo.insertScores).toHaveBeenCalledWith(expect.anything(), [
      { feedbackId: 100, criterionCode: 'GUIDE', rating: 5 },
      { feedbackId: 100, criterionCode: 'HOTEL', rating: 4 },
    ]);
    expect(tx.actors).toEqual([7]);
  });

  it('does not count a row the DB rejected as duplicate (concurrent import)', async () => {
    vi.mocked(repo.insertFeedback).mockResolvedValueOnce(undefined);
    const res = await setup().s.import(7, 10, { source: 'GOOGLE_FORM', csvText: CSV, assignRowNumbers: [] });
    expect(res.imported).toBe(0);
    expect(repo.insertScores).not.toHaveBeenCalled();
  });

  it('rejects import by someone other than the quotation creator', async () => {
    await expect(setup().s.preview(8, 10, { source: 'GOOGLE_FORM', csvText: CSV })).rejects.toBeInstanceOf(
      ForbiddenError,
    );
  });

  it.each([
    ['not confirmed (no group)', { status: 'SENT', groupId: null, groupStatus: null }],
    ['still running the tour', { groupStatus: 'RUNNING' }],
    ['already done', { groupStatus: 'DONE' }],
    ['cancelled', { groupStatus: 'CANCELLED' }],
  ])('rejects import when the group is %s', async (_label, state) => {
    vi.mocked(repo.findQuotation).mockResolvedValueOnce({ ...confirmed, ...state });
    await expect(setup().s.preview(7, 10, { source: 'GOOGLE_FORM', csvText: CSV })).rejects.toBeInstanceOf(
      BusinessRuleError,
    );
  });

  it('is 404 for an unknown quotation', async () => {
    vi.mocked(repo.findQuotation).mockResolvedValueOnce(undefined);
    await expect(setup().s.summary(99)).rejects.toBeInstanceOf(NotFoundError);
  });

  it('summarises averages per criterion and recommend score', async () => {
    const importedAt = new Date('2026-11-24T10:00:00Z');
    const base = {
      source: 'GOOGLE_FORM',
      submittedAtText: null,
      respondentName: null,
      nationality: null,
      bestComment: null,
      improveComment: null,
      contactConsent: null,
      importedAt,
    };
    vi.mocked(repo.list).mockResolvedValueOnce([
      { ...base, id: 1, recommendScore: 9 },
      { ...base, id: 2, recommendScore: null },
    ]);
    vi.mocked(repo.scores).mockResolvedValueOnce([
      { feedbackId: 1, criterionCode: 'GUIDE', rating: 5 },
      { feedbackId: 2, criterionCode: 'GUIDE', rating: 4 },
    ]);
    const sum = await setup().s.summary(10);
    expect(sum.count).toBe(2);
    expect(sum.averages.GUIDE).toBe(4.5);
    // HOTEL đã tắt và báo giá này chưa có điểm HOTEL nên không hiện trong tổng hợp.
    expect(sum.averages).not.toHaveProperty('HOTEL');
    expect(sum.averageRecommend).toBe(9);
    expect(sum.responses[0]!.ratings).toEqual({ GUIDE: 5 });
  });
});
