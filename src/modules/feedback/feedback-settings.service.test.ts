import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeDb, fakeTxRunner } from '../../../test/helpers/fakes.js';
import { BusinessRuleError, ConflictError, NotFoundError } from '../../shared/errors/index.js';
import { feedbackRepository } from './feedback.repository.js';
import { feedbackSettingsRepository as repo } from './feedback-settings.repository.js';
import { createFeedbackSettingsService, resolveFormUrl } from './feedback-settings.service.js';

vi.mock('./feedback-settings.repository.js', () => ({
  feedbackSettingsRepository: {
    listCriteria: vi.fn(),
    findCriterion: vi.fn(),
    findCriterionByCode: vi.fn(),
    nextSortOrder: vi.fn(),
    insertCriterion: vi.fn(),
    updateCriterion: vi.fn(),
    setSortOrder: vi.fn(),
    listForms: vi.fn(),
    upsertForm: vi.fn(),
    deleteForm: vi.fn(),
  },
}));
vi.mock('./feedback.repository.js', () => ({ feedbackRepository: { findQuotation: vi.fn() } }));

const row = (id: number, code: string, isActive = true) => ({
  id,
  code,
  nameVi: code,
  nameEn: code,
  nameZh: code,
  sortOrder: id,
  isActive,
});

const setup = () => {
  const tx = fakeTxRunner();
  return { s: createFeedbackSettingsService({ db: fakeDb, runInTx: tx.runInTx }), tx };
};

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(repo.listCriteria).mockResolvedValue([row(1, 'GUIDE'), row(2, 'HOTEL')]);
});

describe('feedback-settings.service (UC-D04)', () => {
  const body = { code: 'SHOPPING', nameVi: 'Mua sắm', nameEn: 'Shopping', nameZh: '购物' };

  it('adds a criterion at the end of the form, inside the actor transaction', async () => {
    vi.mocked(repo.findCriterionByCode).mockResolvedValueOnce(undefined);
    vi.mocked(repo.nextSortOrder).mockResolvedValueOnce(9);
    vi.mocked(repo.insertCriterion).mockResolvedValueOnce(row(9, 'SHOPPING'));
    const { s, tx } = setup();
    await s.createCriterion(5, body);
    expect(repo.insertCriterion).toHaveBeenCalledWith(expect.anything(), { ...body, sortOrder: 9 });
    expect(tx.actors).toEqual([5]);
  });

  it('rejects a code reserved for the fixed questions and a duplicate code', async () => {
    await expect(setup().s.createCriterion(5, { ...body, code: 'TOUR_CODE' })).rejects.toBeInstanceOf(
      BusinessRuleError,
    );
    vi.mocked(repo.findCriterionByCode).mockResolvedValueOnce({ id: 1 });
    await expect(setup().s.createCriterion(5, body)).rejects.toBeInstanceOf(ConflictError);
    expect(repo.insertCriterion).not.toHaveBeenCalled();
  });

  it('keeps at least one active criterion', async () => {
    vi.mocked(repo.findCriterion).mockResolvedValueOnce(row(1, 'GUIDE'));
    vi.mocked(repo.listCriteria).mockResolvedValueOnce([row(1, 'GUIDE')]);
    await expect(setup().s.updateCriterion(5, 1, { isActive: false })).rejects.toBeInstanceOf(
      BusinessRuleError,
    );
  });

  it('is 404 when updating an unknown criterion', async () => {
    vi.mocked(repo.findCriterion).mockResolvedValueOnce(undefined);
    await expect(setup().s.updateCriterion(5, 99, { nameVi: 'x' })).rejects.toBeInstanceOf(NotFoundError);
  });

  it('reorders only with the full set of ids', async () => {
    await expect(setup().s.reorder(5, [2])).rejects.toBeInstanceOf(BusinessRuleError);
    await expect(setup().s.reorder(5, [2, 2])).rejects.toBeInstanceOf(BusinessRuleError);
    await setup().s.reorder(5, [2, 1]);
    expect(repo.setSortOrder).toHaveBeenNthCalledWith(1, expect.anything(), 2, 1);
    expect(repo.setSortOrder).toHaveBeenNthCalledWith(2, expect.anything(), 1, 2);
  });

  it('builds a per-tour link by replacing MATOUR, URL-encoded', () => {
    const form = {
      formUrl: 'https://forms.gle/x',
      prefillUrl: 'https://f/viewform?entry.1=MATOUR&usp=pp_url',
    };
    expect(resolveFormUrl(form, 'BG 2026/01')).toEqual({
      url: 'https://f/viewform?entry.1=BG%202026%2F01&usp=pp_url',
      prefilled: true,
    });
    expect(resolveFormUrl({ ...form, prefillUrl: null }, 'BG-1')).toEqual({
      url: 'https://forms.gle/x',
      prefilled: false,
    });
  });

  it('returns the links of a quotation, keyed by its quotation number', async () => {
    vi.mocked(feedbackRepository.findQuotation).mockResolvedValueOnce({
      id: 35,
      quotationNumber: 'KB-1',
      status: 'CONFIRMED',
      createdBy: 2,
      groupId: 4,
      groupStatus: 'AWAITING_FEEDBACK',
    });
    vi.mocked(repo.listForms).mockResolvedValueOnce([
      { source: 'WENJUANXING', formUrl: 'https://wj.cn/a', prefillUrl: null, updatedAt: new Date() },
    ]);
    expect(await setup().s.quotationLinks(35)).toEqual([
      { source: 'WENJUANXING', tourCode: 'KB-1', url: 'https://wj.cn/a', prefilled: false },
    ]);
  });
});
