import { describe, expect, it, vi, beforeEach } from 'vitest';
import type { Kysely } from 'kysely';
import type { DB } from '../../../db/database.js';
import type { TxRunner } from '../../../db/transaction.js';
import { buildOpinionContext, validateOpinion, type ContextItem } from './opinions-context.js';
import { BulkReviewOpinionSchema, OpinionSchema } from './opinions.schemas.js';
import { opinionsRepository as repo } from './opinions.repository.js';
import { createOpinionsService } from './opinions.service.js';

vi.mock('./opinions.repository.js', () => ({
  opinionsRepository: Object.fromEntries(
    [
      'quotation',
      'feedback',
      'ratings',
      'markets',
      'countries',
      'lineage',
      'contextItems',
      'updateMarket',
      'replaceAutomatic',
      'list',
      'find',
      'findMany',
      'review',
      'reviewMany',
      'pending',
      'queue',
      'reextractIds',
    ].map((k) => [k, vi.fn()]),
  ),
}));
const recompute = vi.hoisted(() => vi.fn(async () => 1));
vi.mock('./preferences.service.js', () => ({
  createPreferencesService: () => ({ recompute }),
}));
vi.mock('./service-tags.repository.js', () => ({
  serviceTagsRepository: { suggestWithdrawals: vi.fn(async () => {}) },
}));

const item: ContextItem = {
  dayNumber: 2,
  dayId: 22,
  dayTitle: 'Hạ Long',
  hotelId: 1,
  hotelName: 'KS Hạ Long',
  restaurantId: 7,
  restaurantName: 'Nhà hàng R7',
  attractionId: null,
  attractionName: null,
  vehicleRouteId: null,
  vehicleName: null,
  meals: ['L'],
};
const op = {
  aspect: 'FOOD_DIETARY' as const,
  polarity: 'NEG' as const,
  intensity: 3,
  targetRef: 'R1',
  dayRef: 'D2',
  quote: 'no vegetarian food',
  quoteVi: 'không có món chay',
  controllable: true,
  confidence: 0.9,
};

describe('opinion context and guards', () => {
  const context = buildOpinionContext({ id: 12, name: 'Tour A' }, [
    item,
    { ...item, dayNumber: 3, dayId: 23 },
  ]);
  it('reuses one resource reference across days, with distinct day refs', () => {
    expect(Object.keys(context.refs).filter((r) => r.startsWith('R'))).toEqual(['R1']);
    expect(context.refs.D3!.id).toBe(23);
  });
  it('accepts verbatim quote after Unicode/whitespace normalization', () =>
    expect(validateOpinion(op, 'NO  vegetarian\nfood!', context)).toBeNull());
  it.each([
    [{ targetRef: 'R999' }, 'UNKNOWN_TARGET'],
    [{ dayRef: 'H1' }, 'UNKNOWN_DAY'],
    [{ quote: 'invented complaint' }, 'QUOTE_MISMATCH'],
    [{ confidence: 0.49 }, 'LOW_CONFIDENCE'],
    [{ quote: ' ' }, 'QUOTE_MISMATCH'],
  ])('rejects unsafe opinion %j', (change, reason) =>
    expect(validateOpinion({ ...op, ...change }, 'no vegetarian food', context)).toBe(reason),
  );
  it('permits unknown targets rather than guessing', () =>
    expect(
      validateOpinion({ ...op, targetRef: null, dayRef: null }, 'no vegetarian food', context),
    ).toBeNull());
  it('rejects aspects outside controlled vocabulary', () =>
    expect(OpinionSchema.safeParse({ ...op, aspect: 'RELIGION' }).success).toBe(false));
});

describe('opinion extraction orchestration with fake model', () => {
  const db = {} as Kysely<DB>;
  const runInTx: TxRunner = (_actor, fn) => fn(db as never);
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(repo.quotation).mockResolvedValue({
      id: 341,
      tourId: 12,
      createdBy: 9,
      marketSegmentId: 3,
      code: 'QG-12-test',
      name: 'Tour A',
    });
    vi.mocked(repo.contextItems).mockResolvedValue([item]);
    vi.mocked(repo.feedback).mockResolvedValue([
      {
        id: 812,
        nationality: 'Indian',
        respondentName: 'Private Person',
        bestComment: null,
        improveComment: 'no vegetarian food. Private Person: private@example.com',
      } as never,
    ]);
    vi.mocked(repo.ratings).mockResolvedValue([]);
    vi.mocked(repo.markets).mockResolvedValue([{ id: 5, name: 'Ấn Độ', countries: ['IN'] }]);
    vi.mocked(repo.countries).mockResolvedValue([{ code: 'IN', name: 'India' }]);
    vi.mocked(repo.lineage).mockResolvedValue({ templateTourId: 12, rootTourId: 12 });
  });
  function setup(responses = [{ feedbackId: 812, countryCode: 'IN', language: 'en', opinions: [op] }]) {
    const callModel = vi.fn(async () => ({ responses }));
    const core = { callModel: callModel as never, chatModel: () => 'fake' };
    return { service: createOpinionsService({ db, runInTx, core }), callModel };
  }
  it('uses nationality before quotation market and sends redacted text', async () => {
    const { service, callModel } = setup();
    await service.extract(341);
    expect(callModel).toHaveBeenCalledTimes(1);
    expect(JSON.stringify(callModel.mock.calls)).not.toContain('Private Person');
    expect(JSON.stringify(callModel.mock.calls)).not.toContain('private@example.com');
    expect(repo.replaceAutomatic).toHaveBeenCalledWith(
      db,
      341,
      expect.arrayContaining([
        expect.objectContaining({
          feedbackId: 812,
          marketSegmentId: 5,
          targetType: 'RESTAURANT',
          targetId: 7,
          quote: 'no vegetarian food',
        }),
      ]),
    );
  });
  it('drops invented refs, low confidence and response IDs not sent to model', async () => {
    const { service } = setup([
      {
        feedbackId: 812,
        countryCode: 'IN',
        language: 'en',
        opinions: [
          { ...op, targetRef: 'R999' },
          { ...op, confidence: 0.3 },
        ],
      },
      { feedbackId: 999, countryCode: 'IN', language: 'en', opinions: [op] },
    ]);
    await service.extract(341);
    expect(repo.replaceAutomatic).toHaveBeenCalledWith(db, 341, []);
  });
  it('converts ratings without calling a model for empty comments', async () => {
    vi.mocked(repo.feedback).mockResolvedValue([
      { id: 812, nationality: 'IN', respondentName: null, bestComment: null, improveComment: null } as never,
    ]);
    vi.mocked(repo.ratings).mockResolvedValue([{ feedbackId: 812, criterionCode: 'HOTEL', rating: 5 }]);
    const { service, callModel } = setup();
    await service.extract(341);
    expect(callModel).not.toHaveBeenCalled();
    expect(repo.replaceAutomatic).toHaveBeenCalledWith(
      db,
      341,
      expect.arrayContaining([
        expect.objectContaining({
          origin: 'RATING',
          weight: 0.5,
          targetType: 'HOTEL',
          targetId: 1,
          polarity: 1,
        }),
      ]),
    );
  });
  it('does not replace previous opinions when model call fails', async () => {
    const { service, callModel } = setup();
    callModel.mockRejectedValueOnce(new Error('model unavailable'));
    await expect(service.extract(341)).rejects.toThrow('model unavailable');
    expect(repo.replaceAutomatic).not.toHaveBeenCalled();
  });
  it('batches at most25 feedbacks per model request', async () => {
    vi.mocked(repo.feedback).mockResolvedValue(
      Array.from(
        { length: 26 },
        (_, n) =>
          ({
            id: 100 + n,
            nationality: 'IN',
            respondentName: null,
            bestComment: 'good trip',
            improveComment: null,
          }) as never,
      ),
    );
    const { service, callModel } = setup([]);
    await service.extract(341);
    expect(callModel).toHaveBeenCalledTimes(2);
    const calls = callModel.mock.calls as unknown as [{ user: string }][];
    expect((calls[0]![0].user.match(/<<<FEEDBACK id=/g) ?? []).length).toBe(25);
    expect((calls[1]![0].user.match(/<<<FEEDBACK id=/g) ?? []).length).toBe(1);
  });
  it('rejects a review target outside the quotation trip', async () => {
    vi.mocked(repo.find).mockResolvedValue({ id: 1, quotationId: 341 } as never);
    const { service } = setup();
    await expect(service.review(9, 1, { target: { type: 'HOTEL', id: 999 } })).rejects.toThrow(
      'Thực thể không thuộc chuyến',
    );
    expect(repo.review).not.toHaveBeenCalled();
  });
  it('marks manual corrections confirmed so re-extraction cannot overwrite them', async () => {
    vi.mocked(repo.find).mockResolvedValue({ id: 1, quotationId: 341 } as never);
    const { service } = setup();
    await service.review(9, 1, { aspect: 'FOOD_TASTE' });
    expect(repo.review).toHaveBeenCalledWith(
      db,
      1,
      expect.objectContaining({ reviewStatus: 'CONFIRMED', reviewedBy: 9 }),
    );
  });
  it('bulk review writes every id in one call and recomputes each quotation once', async () => {
    vi.mocked(repo.findMany).mockResolvedValue([
      { id: 1, quotationId: 341 },
      { id: 2, quotationId: 341 },
      { id: 3, quotationId: 342 },
    ]);
    vi.mocked(repo.reviewMany).mockResolvedValue([{ id: 1 }, { id: 2 }, { id: 3 }]);
    const { service } = setup();
    const result = await service.reviewMany(9, { ids: [1, 2, 3, 2], reviewStatus: 'REJECTED' });
    expect(repo.findMany).toHaveBeenCalledWith(db, [1, 2, 3]);
    expect(repo.reviewMany).toHaveBeenCalledTimes(1);
    expect(repo.reviewMany).toHaveBeenCalledWith(
      db,
      [1, 2, 3],
      expect.objectContaining({ reviewStatus: 'REJECTED', reviewedBy: 9 }),
    );
    expect(recompute.mock.calls).toEqual([
      [9, 341],
      [9, 342],
    ]);
    expect(result).toEqual({ updated: 3, quotationIds: [341, 342] });
  });
  it('bulk aspect change confirms the opinions, like a single manual correction', async () => {
    vi.mocked(repo.findMany).mockResolvedValue([{ id: 1, quotationId: 341 }]);
    vi.mocked(repo.reviewMany).mockResolvedValue([{ id: 1 }]);
    const { service } = setup();
    await service.reviewMany(9, { ids: [1], aspect: 'FOOD_TASTE' });
    expect(repo.reviewMany).toHaveBeenCalledWith(
      db,
      [1],
      expect.objectContaining({ reviewStatus: 'CONFIRMED', aspect: 'FOOD_TASTE' }),
    );
  });
  it('bulk review writes nothing when any id is missing', async () => {
    vi.mocked(repo.findMany).mockResolvedValue([{ id: 1, quotationId: 341 }]);
    const { service } = setup();
    await expect(service.reviewMany(9, { ids: [1, 404], reviewStatus: 'CONFIRMED' })).rejects.toThrow('404');
    expect(repo.reviewMany).not.toHaveBeenCalled();
    expect(recompute).not.toHaveBeenCalled();
  });
  it('bulk schema needs a change and caps the batch size', () => {
    expect(BulkReviewOpinionSchema.safeParse({ ids: [1] }).success).toBe(false);
    expect(BulkReviewOpinionSchema.safeParse({ ids: [], reviewStatus: 'CONFIRMED' }).success).toBe(false);
    expect(
      BulkReviewOpinionSchema.safeParse({
        ids: Array.from({ length: 1001 }, (_, i) => i + 1),
        aspect: 'PACE',
      }).success,
    ).toBe(false);
    expect(BulkReviewOpinionSchema.safeParse({ ids: [1, 2], reviewStatus: 'CONFIRMED' }).success).toBe(true);
  });
});
