import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeTxRunner } from '../../../../test/helpers/fakes.js';
import { BusinessRuleError, NotFoundError } from '../../../shared/errors/index.js';

vi.mock('./candidates.repository.js', () => ({
  candidatesRepository: {
    templates: vi.fn(),
    confirmed: vi.fn(),
    areaNames: vi.fn(),
    segmentName: vi.fn(),
    tierStars: vi.fn(),
  },
}));

vi.mock('./suggestions.repository.js', () => ({
  suggestionsRepository: {
    request: vi.fn(),
    requestAreaIds: vi.fn(),
    cached: vi.fn(),
    replace: vi.fn(),
    accept: vi.fn(),
  },
}));

const { candidatesRepository: cands } = await import('./candidates.repository.js');
const { suggestionsRepository: repo } = await import('./suggestions.repository.js');
const { createSuggestionsService } = await import('./suggestions.service.js');

function baseReq(overrides: Record<string, unknown> = {}) {
  return {
    id: 10,
    updatedAt: new Date('2026-01-01T00:00:00.000Z'),
    partnerAgentId: 7,
    marketSegmentId: 2,
    starTierId: 3,
    adultCount: 2,
    childCount: 1,
    requirements: 'Cần phòng gia đình',
    extraction: { otherRequests: ['thêm hướng dẫn viên'] },
    nights: 1,
    startDate: '2026-05-01',
    endDate: '2026-05-02',
    budgetPerPerson: '50',
    budgetCurrency: 'USD',
    ...overrides,
  };
}

function makeDeps(overrides: Record<string, unknown> = {}) {
  const tx = fakeTxRunner();
  return {
    deps: {
      db: {} as never,
      runInTx: tx.runInTx,
      core: { assertEnabled: vi.fn(), callModel: vi.fn().mockResolvedValue({ candidates: [] }) },
      knowledge: { search: vi.fn().mockResolvedValue([]) },
      estimator: { estimate: vi.fn() },
      templateSource: { build: vi.fn().mockResolvedValue(null) },
      now: () => new Date('2026-03-01T00:00:00.000Z'),
      ...overrides,
    },
    tx,
  };
}

beforeEach(() => {
  vi.resetAllMocks();
});

describe('createSuggestionsService.suggest', () => {
  it('ném NotFoundError khi yêu cầu không tồn tại', async () => {
    (repo.request as ReturnType<typeof vi.fn>).mockResolvedValue(undefined);
    const { deps } = makeDeps();
    const service = createSuggestionsService(deps);
    await expect(service.suggest(1, 999)).rejects.toThrow(NotFoundError);
  });

  it('không refresh và có cache còn hạn → trả thẳng từ cache, không tính lại', async () => {
    const req = baseReq();
    (repo.request as ReturnType<typeof vi.fn>).mockResolvedValue(req);
    (repo.cached as ReturnType<typeof vi.fn>).mockResolvedValue([
      {
        tourId: 1,
        rank: 1,
        score: 0.5,
        scoreParts: {
          area: 0.5,
          days: 1,
          stars: 1,
          market: 0,
          semantic: 0,
          meta: {
            name: 'Tour A',
            kind: 'TEMPLATE',
            confirmedCount: 0,
            currency: 'USD',
            paying: 10,
            foc: 0,
            estimateError: null,
          },
        },
        estimatedPricePerPerson: 40,
        missingPriceCount: 0,
        reason: null,
        differences: [],
        createdAt: new Date('2026-02-01T00:00:00.000Z'),
      },
    ]);
    const { deps } = makeDeps();
    const service = createSuggestionsService(deps);
    const res = await service.suggest(1, 10, {});
    expect(res.candidates).toHaveLength(1);
    expect(res.candidates[0]!.tourId).toBe(1);
    expect(deps.knowledge.search).not.toHaveBeenCalled();
    expect(repo.replace).not.toHaveBeenCalled();
  });

  it('refresh=true luôn tính lại dù có cache', async () => {
    const req = baseReq();
    (repo.request as ReturnType<typeof vi.fn>).mockResolvedValue(req);
    (repo.requestAreaIds as ReturnType<typeof vi.fn>).mockResolvedValue([100]);
    (cands.templates as ReturnType<typeof vi.fn>).mockResolvedValue([]);
    (repo.cached as ReturnType<typeof vi.fn>).mockResolvedValue([]);
    const { deps, tx } = makeDeps();
    const service = createSuggestionsService(deps);
    const res = await service.suggest(1, 10, { refresh: true });
    expect(repo.replace).toHaveBeenCalledTimes(1);
    expect(tx.actors).toEqual([1]);
    expect(res.excluded.tooFewMatches).toBe(true);
  });

  it('ném BusinessRuleError khi yêu cầu chưa có tỉnh/thành', async () => {
    const req = baseReq();
    (repo.request as ReturnType<typeof vi.fn>).mockResolvedValue(req);
    (repo.requestAreaIds as ReturnType<typeof vi.fn>).mockResolvedValue([]);
    (repo.cached as ReturnType<typeof vi.fn>).mockResolvedValue([]);
    const { deps } = makeDeps();
    const service = createSuggestionsService(deps);
    await expect(service.suggest(1, 10, {})).rejects.toThrow(BusinessRuleError);
    expect(deps.core.assertEnabled).toHaveBeenCalled();
  });

  it('không có tour mẫu nào khớp → trả rows rỗng và vẫn lưu (replace với rows rỗng)', async () => {
    const req = baseReq();
    (repo.request as ReturnType<typeof vi.fn>).mockResolvedValue(req);
    (repo.requestAreaIds as ReturnType<typeof vi.fn>).mockResolvedValue([100]);
    (cands.templates as ReturnType<typeof vi.fn>).mockResolvedValue([]);
    (repo.cached as ReturnType<typeof vi.fn>).mockResolvedValue([]);
    const { deps } = makeDeps();
    const service = createSuggestionsService(deps);
    const res = await service.suggest(1, 10, {});
    expect(repo.replace).toHaveBeenCalledWith(expect.anything(), 10, req.updatedAt, []);
    expect(res.candidates).toEqual([]);
  });

  it('tính đủ chuỗi: templates → confirmed → knowledge.search → estimate → writeReasons → lưu', async () => {
    const req = baseReq();
    (repo.request as ReturnType<typeof vi.fn>).mockResolvedValue(req);
    (repo.requestAreaIds as ReturnType<typeof vi.fn>).mockResolvedValue([100, 101]);
    (cands.templates as ReturnType<typeof vi.fn>).mockResolvedValue([
      { id: 1, name: 'Tour A', durationDays: 2, areaIds: [100], hotelStars: [4] },
    ]);
    (cands.confirmed as ReturnType<typeof vi.fn>).mockResolvedValue([
      { templateId: 1, quotationId: 5, marketSegmentId: 2, confirmedAt: '2026-01-01T00:00:00.000Z' },
    ]);
    (cands.areaNames as ReturnType<typeof vi.fn>).mockResolvedValue([
      { id: 100, name: 'Huế' },
      { id: 101, name: 'Đà Nẵng' },
    ]);
    (cands.segmentName as ReturnType<typeof vi.fn>).mockResolvedValue({ name: 'Khách đoàn' });
    (cands.tierStars as ReturnType<typeof vi.fn>).mockResolvedValue({ stars: 4 });
    (repo.cached as ReturnType<typeof vi.fn>).mockResolvedValue([
        {
          tourId: 1,
          rank: 1,
          score: 0.7,
          scoreParts: {
            area: 1,
            days: 1,
            stars: 1,
            market: 0,
            semantic: 0.8,
            meta: {
              name: 'Tour A',
              kind: 'TEMPLATE',
              confirmedCount: 1,
              currency: 'USD',
              paying: 10,
              foc: 1,
              estimateError: null,
            },
          },
          estimatedPricePerPerson: 42,
          missingPriceCount: 0,
          reason: 'Hợp khu vực',
          differences: [],
          createdAt: new Date('2026-03-01T00:00:00.000Z'),
        },
      ]);

    const { deps, tx } = makeDeps({
      knowledge: {
        search: vi.fn().mockResolvedValue([{ sourceType: 'TOUR_TEMPLATE', sourceId: 1, cosine: 0.8 }]),
      },
      estimator: {
        estimate: vi
          .fn()
          .mockResolvedValue({ pricePerPerson: 42, currency: 'USD', paying: 10, foc: 1, missingPriceCount: 0 }),
      },
      templateSource: { build: vi.fn().mockResolvedValue({ sections: [{ text: 'tài liệu tour A' }] }) },
      core: {
        assertEnabled: vi.fn(),
        callModel: vi.fn().mockResolvedValue({
          candidates: [{ tourId: 1, reason: 'Hợp khu vực', differences: [] }],
        }),
      },
    });
    const service = createSuggestionsService(deps);
    const res = await service.suggest(9, 10, { refresh: true, limit: 2 });

    expect(deps.core.assertEnabled).toHaveBeenCalled();
    expect(deps.knowledge.search).toHaveBeenCalledTimes(1);
    expect(deps.estimator.estimate).toHaveBeenCalledWith(
      9,
      expect.objectContaining({ tourId: 1, partnerAgentId: 7, marketSegmentId: 2, startDate: '2026-05-01' }),
    );
    expect(deps.core.callModel).toHaveBeenCalledTimes(1);
    expect(repo.replace).toHaveBeenCalledWith(
      expect.anything(),
      10,
      req.updatedAt,
      expect.arrayContaining([expect.objectContaining({ tourId: 1, reason: 'Hợp khu vực' })]),
    );
    expect(tx.actors).toEqual([9]);
    expect(res.candidates).toHaveLength(1);
    expect(res.candidates[0]).toMatchObject({ tourId: 1, reason: 'Hợp khu vực' });
  });
});

describe('createSuggestionsService.saved', () => {
  it('ném NotFoundError khi yêu cầu không tồn tại', async () => {
    (repo.request as ReturnType<typeof vi.fn>).mockResolvedValue(undefined);
    const { deps } = makeDeps();
    const service = createSuggestionsService(deps);
    await expect(service.saved(999)).rejects.toThrow(NotFoundError);
  });

  it('trả response dựng từ cache hiện có, không tính lại', async () => {
    const req = baseReq();
    (repo.request as ReturnType<typeof vi.fn>).mockResolvedValue(req);
    (repo.cached as ReturnType<typeof vi.fn>).mockResolvedValue([]);
    const { deps } = makeDeps();
    const service = createSuggestionsService(deps);
    const res = await service.saved(10);
    expect(res.requestId).toBe(10);
    expect(res.excluded.tooFewMatches).toBe(true);
    expect(cands.templates).not.toHaveBeenCalled();
  });
});

describe('createSuggestionsService.accept', () => {
  it('ném NotFoundError khi không có gợi ý nào được đánh dấu (repo.accept trả 0)', async () => {
    (repo.accept as ReturnType<typeof vi.fn>).mockResolvedValue(0);
    const { deps } = makeDeps();
    const service = createSuggestionsService(deps);
    await expect(service.accept(1, 10, 1)).rejects.toThrow(NotFoundError);
  });

  it('đánh dấu thành công khi repo.accept trả số dòng > 0', async () => {
    (repo.accept as ReturnType<typeof vi.fn>).mockResolvedValue(1);
    const { deps, tx } = makeDeps();
    const service = createSuggestionsService(deps);
    await expect(service.accept(1, 10, 1)).resolves.toBeUndefined();
    expect(tx.actors).toEqual([1]);
    expect(repo.accept).toHaveBeenCalledWith(expect.anything(), 10, 1);
  });
});
