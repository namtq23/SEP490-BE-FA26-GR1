import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeDb, fakeTxRunner } from '../../../test/helpers/fakes.js';

// Lưu / gửi / duyệt khảo sát xếp việc index AI (UC AI-02); test này chỉ kiểm nghiệp vụ khảo sát.
vi.mock('../ai/sources/supplier-doc-jobs.js', () => ({
  supplierDocJobs: { survey: vi.fn(async () => {}) },
}));

vi.mock('./surveys.repository.js', () => ({
  surveysRepository: {
    listCriteria: vi.fn(),
    findSupplierById: vi.fn(),
    findAllSurveys: vi.fn(),
    findBySupplier: vi.fn(),
    findById: vi.fn(),
    findScoresBySurveyIds: vi.fn(),
    findPrevious: vi.fn(),
    createSurvey: vi.fn(),
    updateSurvey: vi.fn(),
    replaceScores: vi.fn(),
  },
}));

const { createSurveysService } = await import('./surveys.service.js');
const { surveysRepository: repo } = await import('./surveys.repository.js');

const BASE_CRITERIA = [
  { id: 1, code: 'QUALITY', name: 'Chất lượng', detail: 'Chi tiết', weight: 2, sortOrder: 1 },
  { id: 2, code: 'PRICE', name: 'Giá', detail: null, weight: 1, sortOrder: 2 },
];

function setup() {
  const tx = fakeTxRunner();
  const service = createSurveysService({ db: fakeDb, runInTx: tx.runInTx });
  return { service, tx };
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe('listLatestBySupplier', () => {
  it('dedups by supplier keeping the latest submitted row (drafts skipped), computes score + verdict', async () => {
    (repo.findAllSurveys as ReturnType<typeof vi.fn>).mockResolvedValue([
      { id: 12, supplierId: 1, surveyDate: new Date('2026-03-01'), status: 'draft' },
      { id: 10, supplierId: 1, surveyDate: new Date('2026-02-01'), status: 'reviewed' },
      { id: 9, supplierId: 1, surveyDate: new Date('2026-01-01'), status: 'reviewed' },
      { id: 11, supplierId: 2, surveyDate: new Date('2026-02-05'), status: 'draft' },
    ]);
    (repo.listCriteria as ReturnType<typeof vi.fn>).mockResolvedValue(BASE_CRITERIA);
    (repo.findScoresBySurveyIds as ReturnType<typeof vi.fn>).mockResolvedValue([
      { surveyId: 10, criterionId: '1', score: 5, isCustom: false },
      { surveyId: 10, criterionId: '2', score: 3, isCustom: false },
      { surveyId: 11, criterionId: '1', score: null, isCustom: false },
    ]);

    const { service } = setup();
    const result = await service.listLatestBySupplier();

    expect(repo.findScoresBySurveyIds).toHaveBeenCalledWith(fakeDb, [10]);
    expect(result['1']!.id).toBe('10');
    expect(result['1']!.date).toBe('2026-02-01');
    expect(result['1']!.score).toBe(4.33);
    expect(result['1']!.verdict).toBe('recommended');
    // NCC chỉ có phiếu nháp → chưa có đánh giá.
    expect(result['2']).toBeUndefined();
  });

  it('treats a non-base criterionId as a custom criterion with zero weight', async () => {
    (repo.findAllSurveys as ReturnType<typeof vi.fn>).mockResolvedValue([
      { id: 20, supplierId: 5, surveyDate: new Date('2026-03-01'), status: 'submitted' },
    ]);
    (repo.listCriteria as ReturnType<typeof vi.fn>).mockResolvedValue(BASE_CRITERIA);
    (repo.findScoresBySurveyIds as ReturnType<typeof vi.fn>).mockResolvedValue([
      { surveyId: 20, criterionId: 'custom-1', score: 2, isCustom: true },
    ]);

    const { service } = setup();
    const result = await service.listLatestBySupplier();

    expect(result['5']!.score).toBe(2);
    expect(result['5']!.verdict).toBe('not_recommended');
  });

  it('skips the findScoresBySurveyIds call entirely when there are no latest ids', async () => {
    (repo.findAllSurveys as ReturnType<typeof vi.fn>).mockResolvedValue([]);
    (repo.listCriteria as ReturnType<typeof vi.fn>).mockResolvedValue(BASE_CRITERIA);
    (repo.findScoresBySurveyIds as ReturnType<typeof vi.fn>).mockResolvedValue([]);

    const { service } = setup();
    const result = await service.listLatestBySupplier();

    expect(result).toEqual({});
    expect(repo.findScoresBySurveyIds).toHaveBeenCalledWith(fakeDb, []);
  });
});

describe('listCriteria', () => {
  it('maps rows and falls back detail to undefined when null', async () => {
    (repo.listCriteria as ReturnType<typeof vi.fn>).mockResolvedValue(BASE_CRITERIA);
    const { service } = setup();
    const result = await service.listCriteria();
    expect(result).toEqual([
      { id: '1', code: 'QUALITY', name: 'Chất lượng', detail: 'Chi tiết', weight: 2, sortOrder: 1 },
      { id: '2', code: 'PRICE', name: 'Giá', detail: undefined, weight: 1, sortOrder: 2 },
    ]);
  });
});

describe('prepare', () => {
  it('throws 404 when supplier not found', async () => {
    (repo.findSupplierById as ReturnType<typeof vi.fn>).mockResolvedValue(undefined);
    const { service } = setup();
    await expect(service.prepare(99)).rejects.toMatchObject({ statusCode: 404, code: 'NOT_FOUND' });
  });

  it('returns supplier + criteria with previous = null when there is no earlier survey', async () => {
    (repo.findSupplierById as ReturnType<typeof vi.fn>).mockResolvedValue({ id: 1, name: 'Nhà hàng A' });
    (repo.listCriteria as ReturnType<typeof vi.fn>).mockResolvedValue(BASE_CRITERIA);
    (repo.findPrevious as ReturnType<typeof vi.fn>).mockResolvedValue(undefined);

    const { service } = setup();
    const result = await service.prepare(1);

    expect(result.supplierName).toBe('Nhà hàng A');
    expect(result.criteria).toHaveLength(2);
    expect(result.previous).toBeNull();
    expect(result.previousSurveyorName).toBeUndefined();
    expect(repo.findScoresBySurveyIds).not.toHaveBeenCalled();
  });

  it('returns previous survey details and falls previousSurveyorName back to undefined when empty', async () => {
    (repo.findSupplierById as ReturnType<typeof vi.fn>).mockResolvedValue({ id: 1, name: 'Nhà hàng A' });
    (repo.listCriteria as ReturnType<typeof vi.fn>).mockResolvedValue(BASE_CRITERIA);
    const prevCreatedAt = new Date('2026-01-01T00:00:00.000Z');
    (repo.findPrevious as ReturnType<typeof vi.fn>).mockResolvedValue({
      id: 5,
      supplierId: 1,
      surveyDate: new Date('2026-01-01'),
      surveyorId: 7,
      status: 'reviewed',
      generalNote: null,
      createdAt: prevCreatedAt,
      updatedAt: prevCreatedAt,
      surveyorFirstName: null,
      surveyorLastName: null,
    });
    (repo.findScoresBySurveyIds as ReturnType<typeof vi.fn>).mockResolvedValue([
      { surveyId: 5, criterionId: '1', score: 4, note: null, criterionName: null, criterionDetail: null, isCustom: false },
    ]);

    const { service } = setup();
    const result = await service.prepare(1);

    expect(result.previous).toMatchObject({ id: '5', surveyDate: '2026-01-01', status: 'reviewed' });
    expect(result.previous?.scores).toEqual([
      { criterionId: '1', score: 4, note: undefined, criterionName: undefined, criterionDetail: undefined, isCustom: false },
    ]);
    expect(result.previousSurveyorName).toBeUndefined();
  });
});

describe('listBySupplier', () => {
  it('computes delta against the nearest later non-draft survey, skipping drafts', async () => {
    (repo.findBySupplier as ReturnType<typeof vi.fn>).mockResolvedValue([
      { id: 3, supplierId: 1, surveyDate: new Date('2026-03-01'), surveyorId: 1, status: 'reviewed', generalNote: null, submittedAt: null, reviewerId: null, reviewedAt: null, reviewComment: null, createdAt: new Date('2026-03-01'), updatedAt: new Date('2026-03-01'), surveyorFirstName: 'An', surveyorLastName: 'Nguyen' },
      { id: 2, supplierId: 1, surveyDate: new Date('2026-02-01'), surveyorId: 1, status: 'draft', generalNote: null, submittedAt: null, reviewerId: null, reviewedAt: null, reviewComment: null, createdAt: new Date('2026-02-01'), updatedAt: new Date('2026-02-01'), surveyorFirstName: 'An', surveyorLastName: 'Nguyen' },
      { id: 1, supplierId: 1, surveyDate: new Date('2026-01-01'), surveyorId: 1, status: 'reviewed', generalNote: null, submittedAt: null, reviewerId: null, reviewedAt: null, reviewComment: null, createdAt: new Date('2026-01-01'), updatedAt: new Date('2026-01-01'), surveyorFirstName: 'An', surveyorLastName: 'Nguyen' },
    ]);
    (repo.listCriteria as ReturnType<typeof vi.fn>).mockResolvedValue(BASE_CRITERIA);
    (repo.findScoresBySurveyIds as ReturnType<typeof vi.fn>).mockResolvedValue([
      { surveyId: 3, criterionId: '1', score: 5, isCustom: false },
      { surveyId: 3, criterionId: '2', score: 5, isCustom: false },
      { surveyId: 1, criterionId: '1', score: 3, isCustom: false },
      { surveyId: 1, criterionId: '2', score: 3, isCustom: false },
    ]);

    const { service } = setup();
    const result = await service.listBySupplier(1);

    expect(result).toHaveLength(3);
    expect(result[0]!.score).toBe(5);
    expect(result[0]!.delta).toBe(2);
    expect(result[1]!.score).toBeNull();
    expect(result[1]!.delta).toBeNull();
    expect(result[2]!.delta).toBeNull();
    expect(result[0]!.surveyorName).toBe('Nguyen An');
  });

  it('returns an empty array and skips scores lookup when the supplier has no surveys', async () => {
    (repo.findBySupplier as ReturnType<typeof vi.fn>).mockResolvedValue([]);
    (repo.listCriteria as ReturnType<typeof vi.fn>).mockResolvedValue(BASE_CRITERIA);
    (repo.findScoresBySurveyIds as ReturnType<typeof vi.fn>).mockResolvedValue([]);

    const { service } = setup();
    const result = await service.listBySupplier(42);

    expect(result).toEqual([]);
    expect(repo.findScoresBySurveyIds).toHaveBeenCalledWith(fakeDb, []);
  });
});

describe('get', () => {
  it('throws 404 when survey not found', async () => {
    (repo.findById as ReturnType<typeof vi.fn>).mockResolvedValue(undefined);
    const { service } = setup();
    await expect(service.get(123)).rejects.toMatchObject({ statusCode: 404, code: 'NOT_FOUND' });
  });

  const baseSurvey = {
    id: 7,
    supplierId: 1,
    surveyDate: new Date('2026-02-01'),
    surveyorId: 2,
    status: 'submitted',
    generalNote: 'ghi chú',
    submittedAt: new Date('2026-02-01T10:00:00.000Z'),
    reviewerId: null,
    reviewedAt: null,
    reviewComment: null,
    createdAt: new Date('2026-02-01T09:00:00.000Z'),
    updatedAt: new Date('2026-02-01T09:00:00.000Z'),
    supplierName: 'Nhà hàng B',
    surveyorFirstName: 'Binh',
    surveyorLastName: 'Tran',
    reviewerFirstName: null,
    reviewerLastName: null,
  };

  it('builds criteria from actual scores when scores exist, matching base criteria and marking unmatched ones custom', async () => {
    (repo.findById as ReturnType<typeof vi.fn>).mockResolvedValue(baseSurvey);
    (repo.listCriteria as ReturnType<typeof vi.fn>).mockResolvedValue(BASE_CRITERIA);
    (repo.findScoresBySurveyIds as ReturnType<typeof vi.fn>).mockResolvedValueOnce([
      { surveyId: 7, criterionId: '1', score: 4, note: null, criterionName: null, criterionDetail: null, isCustom: false },
      { surveyId: 7, criterionId: 'extra', score: 2, note: null, criterionName: 'Thêm', criterionDetail: null, isCustom: true },
    ]);
    (repo.findPrevious as ReturnType<typeof vi.fn>).mockResolvedValue(undefined);

    const { service } = setup();
    const result = await service.get(7);

    expect(result.criteria).toEqual([
      { id: '1', code: 'QUALITY', name: 'Chất lượng', detail: 'Chi tiết', weight: 2, sortOrder: 1 },
      { id: 'extra', code: 'CUSTOM_2', name: 'Thêm', detail: undefined, sortOrder: 101, isCustom: true },
    ]);
    expect(result.supplierName).toBe('Nhà hàng B');
    expect(result.surveyorName).toBe('Tran Binh');
    expect(result.reviewerName).toBeUndefined();
    expect(result.previous).toBeNull();
    expect(result.previousSurveyorName).toBeUndefined();
  });

  it('falls back to the raw base criteria list when the survey has no scores', async () => {
    (repo.findById as ReturnType<typeof vi.fn>).mockResolvedValue(baseSurvey);
    (repo.listCriteria as ReturnType<typeof vi.fn>).mockResolvedValue(BASE_CRITERIA);
    (repo.findScoresBySurveyIds as ReturnType<typeof vi.fn>).mockResolvedValueOnce([]);
    (repo.findPrevious as ReturnType<typeof vi.fn>).mockResolvedValue(undefined);

    const { service } = setup();
    const result = await service.get(7);

    expect(result.criteria).toEqual([
      { id: '1', code: 'QUALITY', name: 'Chất lượng', detail: 'Chi tiết', weight: 2, sortOrder: 1 },
      { id: '2', code: 'PRICE', name: 'Giá', detail: undefined, weight: 1, sortOrder: 2 },
    ]);
  });

  it('includes previous survey and reviewer name when present', async () => {
    const reviewedSurvey = {
      ...baseSurvey,
      reviewerId: 9,
      reviewedAt: new Date('2026-02-02T10:00:00.000Z'),
      reviewComment: 'Tốt',
      reviewerFirstName: 'Chau',
      reviewerLastName: 'Le',
    };
    (repo.findById as ReturnType<typeof vi.fn>).mockResolvedValue(reviewedSurvey);
    (repo.listCriteria as ReturnType<typeof vi.fn>).mockResolvedValue(BASE_CRITERIA);
    (repo.findScoresBySurveyIds as ReturnType<typeof vi.fn>)
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([
        { surveyId: 4, criterionId: '1', score: 3, note: null, criterionName: null, criterionDetail: null, isCustom: false },
      ]);
    (repo.findPrevious as ReturnType<typeof vi.fn>).mockResolvedValue({
      id: 4,
      supplierId: 1,
      surveyDate: new Date('2026-01-01'),
      surveyorId: 2,
      status: 'reviewed',
      generalNote: null,
      createdAt: new Date('2026-01-01'),
      updatedAt: new Date('2026-01-01'),
      surveyorFirstName: 'Binh',
      surveyorLastName: 'Tran',
    });

    const { service } = setup();
    const result = await service.get(7);

    expect(result.reviewerName).toBe('Le Chau');
    expect(result.previous).toMatchObject({ id: '4' });
    expect(result.previousSurveyorName).toBe('Tran Binh');
    expect(repo.findPrevious).toHaveBeenCalledWith(fakeDb, 1, reviewedSurvey.surveyDate, 7);
  });
});

describe('create', () => {
  it('runs inside the actor transaction and returns the created survey with saved scores', async () => {
    const createdAt = new Date('2026-04-01T00:00:00.000Z');
    (repo.createSurvey as ReturnType<typeof vi.fn>).mockResolvedValue({
      id: 100,
      supplierId: 1,
      surveyDate: new Date('2026-04-01'),
      surveyorId: 3,
      status: 'draft',
      generalNote: 'note',
      createdAt,
      updatedAt: createdAt,
    });
    (repo.replaceScores as ReturnType<typeof vi.fn>).mockResolvedValue([
      { surveyId: 100, criterionId: '1', score: 5, note: null, criterionName: null, criterionDetail: null, isCustom: false },
    ]);

    const { service, tx } = setup();
    const result = await service.create(3, {
      supplierId: 1,
      surveyDate: '2026-04-01',
      generalNote: 'note',
      scores: [{ criterionId: '1', score: 5 }],
    });

    expect(tx.actors).toEqual([3]);
    expect(repo.createSurvey).toHaveBeenCalledWith(expect.anything(), {
      supplierId: 1,
      surveyDate: new Date('2026-04-01'),
      surveyorId: 3,
      generalNote: 'note',
    });
    expect(repo.replaceScores).toHaveBeenCalledWith(expect.anything(), 100, [{ criterionId: '1', score: 5 }]);
    expect(result).toMatchObject({ id: '100', supplierId: '1', status: 'draft', surveyDate: '2026-04-01' });
    expect(result.scores).toEqual([
      { criterionId: '1', score: 5, note: undefined, criterionName: undefined, criterionDetail: undefined, isCustom: false },
    ]);
  });

  it('defaults a missing generalNote to null', async () => {
    const createdAt = new Date('2026-04-01T00:00:00.000Z');
    (repo.createSurvey as ReturnType<typeof vi.fn>).mockResolvedValue({
      id: 101,
      supplierId: 1,
      surveyDate: new Date('2026-04-01'),
      surveyorId: 3,
      status: 'draft',
      generalNote: null,
      createdAt,
      updatedAt: createdAt,
    });
    (repo.replaceScores as ReturnType<typeof vi.fn>).mockResolvedValue([]);

    const { service } = setup();
    await service.create(3, { supplierId: 1, surveyDate: '2026-04-01', scores: [] });

    expect(repo.createSurvey).toHaveBeenCalledWith(expect.anything(), expect.objectContaining({ generalNote: null }));
  });
});

describe('update', () => {
  it('throws 404 when the survey does not exist', async () => {
    (repo.findById as ReturnType<typeof vi.fn>).mockResolvedValue(undefined);
    const { service } = setup();
    await expect(service.update(1, 999, {})).rejects.toMatchObject({ statusCode: 404, code: 'NOT_FOUND' });
    expect(repo.updateSurvey).not.toHaveBeenCalled();
  });

  it('replaces scores and includes surveyDate/generalNote only when provided', async () => {
    (repo.findById as ReturnType<typeof vi.fn>).mockResolvedValue({ id: 5 });
    const updatedAt = new Date('2026-05-01T00:00:00.000Z');
    (repo.updateSurvey as ReturnType<typeof vi.fn>).mockResolvedValue({
      id: 5,
      supplierId: 1,
      surveyDate: new Date('2026-05-01'),
      surveyorId: 2,
      status: 'draft',
      generalNote: 'updated',
      createdAt: updatedAt,
      updatedAt,
    });
    (repo.replaceScores as ReturnType<typeof vi.fn>).mockResolvedValue([
      { surveyId: 5, criterionId: '1', score: 2, note: null, criterionName: null, criterionDetail: null, isCustom: false },
    ]);

    const { service, tx } = setup();
    const result = await service.update(1, 5, {
      surveyDate: '2026-05-01',
      generalNote: 'updated',
      scores: [{ criterionId: '1', score: 2 }],
    });

    expect(tx.actors).toEqual([1]);
    expect(repo.updateSurvey).toHaveBeenCalledWith(expect.anything(), 5, {
      surveyDate: new Date('2026-05-01'),
      generalNote: 'updated',
    });
    expect(repo.replaceScores).toHaveBeenCalledWith(expect.anything(), 5, [{ criterionId: '1', score: 2 }]);
    expect(repo.findScoresBySurveyIds).not.toHaveBeenCalled();
    expect(result.generalNote).toBe('updated');
  });

  it('refetches existing scores and omits date/note fields when neither is provided', async () => {
    (repo.findById as ReturnType<typeof vi.fn>).mockResolvedValue({ id: 6 });
    const updatedAt = new Date('2026-05-02T00:00:00.000Z');
    (repo.updateSurvey as ReturnType<typeof vi.fn>).mockResolvedValue({
      id: 6,
      supplierId: 1,
      surveyDate: new Date('2026-05-02'),
      surveyorId: 2,
      status: 'draft',
      generalNote: null,
      createdAt: updatedAt,
      updatedAt,
    });
    (repo.findScoresBySurveyIds as ReturnType<typeof vi.fn>).mockResolvedValue([]);

    const { service } = setup();
    await service.update(1, 6, {});

    expect(repo.updateSurvey).toHaveBeenCalledWith(expect.anything(), 6, {});
    expect(repo.replaceScores).not.toHaveBeenCalled();
    expect(repo.findScoresBySurveyIds).toHaveBeenCalledWith(fakeDb, [6]);
  });

  it('clears generalNote to null when an empty string is provided', async () => {
    (repo.findById as ReturnType<typeof vi.fn>).mockResolvedValue({ id: 6 });
    const updatedAt = new Date('2026-05-03T00:00:00.000Z');
    (repo.updateSurvey as ReturnType<typeof vi.fn>).mockResolvedValue({
      id: 6,
      supplierId: 1,
      surveyDate: new Date('2026-05-03'),
      surveyorId: 2,
      status: 'draft',
      generalNote: null,
      createdAt: updatedAt,
      updatedAt,
    });
    (repo.findScoresBySurveyIds as ReturnType<typeof vi.fn>).mockResolvedValue([]);

    const { service } = setup();
    await service.update(1, 6, { generalNote: '' });

    expect(repo.updateSurvey).toHaveBeenCalledWith(expect.anything(), 6, { generalNote: null });
  });
});

describe('submit', () => {
  it('throws 404 when the survey does not exist', async () => {
    (repo.findById as ReturnType<typeof vi.fn>).mockResolvedValue(undefined);
    const { service } = setup();
    await expect(service.submit(1, 999)).rejects.toMatchObject({ statusCode: 404, code: 'NOT_FOUND' });
  });

  it('throws 422 when the survey is not in draft status', async () => {
    (repo.findById as ReturnType<typeof vi.fn>).mockResolvedValue({ id: 5, status: 'submitted' });
    const { service } = setup();
    await expect(service.submit(1, 5)).rejects.toMatchObject({ statusCode: 422, code: 'VALIDATION_ERROR' });
    expect(repo.updateSurvey).not.toHaveBeenCalled();
  });

  it('submits a draft survey, setting status and submittedAt', async () => {
    (repo.findById as ReturnType<typeof vi.fn>).mockResolvedValue({ id: 5, status: 'draft' });
    const submittedAt = new Date('2026-06-01T00:00:00.000Z');
    (repo.updateSurvey as ReturnType<typeof vi.fn>).mockResolvedValue({
      id: 5,
      supplierId: 1,
      surveyDate: new Date('2026-06-01'),
      surveyorId: 2,
      status: 'submitted',
      generalNote: null,
      submittedAt,
      createdAt: submittedAt,
      updatedAt: submittedAt,
    });
    (repo.findScoresBySurveyIds as ReturnType<typeof vi.fn>).mockResolvedValue([]);

    const { service, tx } = setup();
    const result = await service.submit(9, 5);

    expect(tx.actors).toEqual([9]);
    expect(repo.updateSurvey).toHaveBeenCalledWith(expect.anything(), 5, {
      status: 'submitted',
      submittedAt: expect.any(Date),
    });
    expect(result.status).toBe('submitted');
    expect(result.submittedAt).toBe(submittedAt.toISOString());
  });
});

describe('review', () => {
  it('throws 404 when the survey does not exist', async () => {
    (repo.findById as ReturnType<typeof vi.fn>).mockResolvedValue(undefined);
    const { service } = setup();
    await expect(service.review(1, 999, 'ok')).rejects.toMatchObject({ statusCode: 404, code: 'NOT_FOUND' });
  });

  it('marks the survey reviewed with trimmed comment, reviewer id, and reviewedAt', async () => {
    (repo.findById as ReturnType<typeof vi.fn>).mockResolvedValue({ id: 5, status: 'submitted' });
    const reviewedAt = new Date('2026-06-02T00:00:00.000Z');
    (repo.updateSurvey as ReturnType<typeof vi.fn>).mockResolvedValue({
      id: 5,
      supplierId: 1,
      surveyDate: new Date('2026-06-02'),
      surveyorId: 2,
      status: 'reviewed',
      generalNote: null,
      submittedAt: new Date('2026-06-01'),
      reviewerId: 9,
      reviewedAt,
      reviewComment: 'Tốt',
      createdAt: reviewedAt,
      updatedAt: reviewedAt,
    });
    (repo.findScoresBySurveyIds as ReturnType<typeof vi.fn>).mockResolvedValue([]);

    const { service, tx } = setup();
    const result = await service.review(9, 5, '  Tốt  ');

    expect(tx.actors).toEqual([9]);
    expect(repo.updateSurvey).toHaveBeenCalledWith(expect.anything(), 5, {
      status: 'reviewed',
      reviewerId: 9,
      reviewedAt: expect.any(Date),
      reviewComment: 'Tốt',
    });
    expect(result.status).toBe('reviewed');
    expect(result.reviewerId).toBe('9');
    expect(result.reviewComment).toBe('Tốt');
  });
});
