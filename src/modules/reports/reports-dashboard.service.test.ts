import { describe, expect, it, vi } from 'vitest';
import { fakeDb } from '../../../test/helpers/fakes.js';
import type { ReportsDashboardRepository } from './reports-dashboard.repository.js';
import { createReportsDashboardService, periodRange, previousAnchor } from './reports-dashboard.service.js';

const marginFloorPct = vi.fn().mockResolvedValue(8);
vi.mock('../quotations/quotation-pricing-context.repository.js', () => ({
  quotationPricingContextRepository: { marginFloorPct: (...args: unknown[]) => marginFloorPct(...args) },
}));

describe('periodRange', () => {
  it('month: trả về đúng ngày đầu/cuối tháng và nhãn', () => {
    expect(periodRange('month', '2026-06-15')).toEqual({
      from: '2026-06-01',
      to: '2026-06-30',
      label: 'Tháng 6/2026',
    });
  });

  it('month: tháng 12 lăn qua năm sau vẫn tính đúng ngày cuối tháng', () => {
    expect(periodRange('month', '2026-12-15')).toEqual({
      from: '2026-12-01',
      to: '2026-12-31',
      label: 'Tháng 12/2026',
    });
  });

  it('quarter: neo giữa quý, trả về cả quý và nhãn quý', () => {
    expect(periodRange('quarter', '2026-05-10')).toEqual({
      from: '2026-04-01',
      to: '2026-06-30',
      label: 'Quý 2/2026',
    });
  });

  it('quarter: quý 4 lăn qua năm sau khi tính ngày cuối', () => {
    expect(periodRange('quarter', '2026-11-10')).toEqual({
      from: '2026-10-01',
      to: '2026-12-31',
      label: 'Quý 4/2026',
    });
  });

  it('year: trả về cả năm và nhãn năm', () => {
    expect(periodRange('year', '2026-03-01')).toEqual({
      from: '2026-01-01',
      to: '2026-12-31',
      label: 'Năm 2026',
    });
  });
});

describe('previousAnchor', () => {
  it('month: ngày cuối tháng trước', () => {
    expect(previousAnchor('month', '2026-06-15')).toBe('2026-05-31');
  });

  it('year: ngày cuối năm trước', () => {
    expect(previousAnchor('year', '2026-06-15')).toBe('2025-12-31');
  });
});

const quoteBase = {
  marketSegmentId: 1,
  createdBy: 10,
  ownerName: 'Owner A',
  partnerName: 'Partner A',
};

function setup(overrides: Partial<Record<keyof ReportsDashboardRepository, unknown>> = {}) {
  const quotes = [
    {
      ...quoteBase,
      id: 1,
      quotationNumber: 'BG-001',
      versionNumber: 1,
      status: 'CONFIRMED' as const,
      currencyCode: 'USD',
      exchangeRateBaseCurrency: 'VND',
      exchangeRate: 1,
      totalAmount: 1000,
      totalCostAmount: 600,
      createdAt: '2026-06-05T00:00:00Z',
      sentAt: '2026-06-06T00:00:00Z',
      confirmedAt: '2026-06-10T00:00:00Z',
    },
    {
      ...quoteBase,
      id: 2,
      quotationNumber: 'BG-002',
      versionNumber: 2,
      status: 'SENT' as const,
      ownerName: 'Owner B',
      partnerName: 'Partner B',
      currencyCode: 'VND',
      exchangeRateBaseCurrency: 'USD',
      exchangeRate: 2,
      totalAmount: 50,
      totalCostAmount: 20,
      createdAt: '2026-06-01T00:00:00Z',
      sentAt: '2026-06-02T00:00:00Z',
      confirmedAt: null,
    },
    {
      ...quoteBase,
      id: 3,
      quotationNumber: 'BG-003',
      versionNumber: 1,
      status: 'DRAFT' as const,
      currencyCode: 'EUR',
      exchangeRateBaseCurrency: 'EUR',
      exchangeRate: 1,
      totalAmount: 300,
      totalCostAmount: 100,
      createdAt: '2026-06-03T00:00:00Z',
      sentAt: null,
      confirmedAt: null,
    },
  ];
  const segments = [{ id: 1, name: 'Segment 1', markupMin: 5, markupMax: 15, sortOrder: 1 }];
  const seasons = [
    {
      id: 1,
      code: 'S1',
      name: 'Mùa 1',
      seasonType: 'PEAK' as const,
      startDate: '2026-06-01',
      endDate: '2026-06-30',
      priority: 1,
      defaultSurchargePct: 10,
      disabled: false,
    },
  ];
  const suppliers = [
    {
      id: 1,
      serviceCategory: 'ACCOMMODATION',
      areaId: 5,
      areaCode: 'HN',
      areaName: 'Hà Nội',
      vehicleRegionId: null,
      vehicleRegionCode: null,
      vehicleRegionName: null,
      supplierName: 'Hotel A',
    },
    {
      id: 2,
      serviceCategory: 'TRANSPORT',
      areaId: null,
      areaCode: null,
      areaName: null,
      vehicleRegionId: 9,
      vehicleRegionCode: 'MB',
      vehicleRegionName: 'Miền Bắc',
      supplierName: 'Transport B',
    },
  ];
  const approvedSheets = [{ supplierId: 1, seasonId: 1 }];
  const repo = {
    quotations: vi.fn().mockResolvedValue(quotes),
    segments: vi.fn().mockResolvedValue(segments),
    seasons: vi.fn().mockResolvedValue(seasons),
    suppliers: vi.fn().mockResolvedValue(suppliers),
    approvedSheets: vi.fn().mockResolvedValue(approvedSheets),
    itemFiguresByServiceType: vi.fn().mockResolvedValue([]),
    ...overrides,
  } as unknown as ReportsDashboardRepository;
  const service = createReportsDashboardService({ db: fakeDb, repo });
  return { service, repo, quotes, segments, seasons, suppliers, approvedSheets };
}

describe('reports-dashboard.service dashboard()', () => {
  it('tính KPI, lưới độ phủ, biểu đồ và danh sách báo giá cho kỳ hiện tại', async () => {
    const { service, repo } = setup();
    const result = await service.dashboard({ period: 'month', anchorDate: '2026-06-15' });

    expect(result.periodLabel).toBe('Tháng 6/2026');
    expect(result.range).toEqual({ from: '2026-06-01', to: '2026-06-30' });
    expect(result.marginFloorPct).toBe(8);
    expect(marginFloorPct).toHaveBeenCalledWith(fakeDb, '2026-06-30');

    // Báo giá EUR không quy đổi được USD bị loại hoàn toàn khỏi phạm vi.
    expect(result.current).toEqual({
      quotesCount: 1,
      confirmedCount: 1,
      closeRatePct: 50,
      revenueUsd: 1000,
      grossMarginUsd: 400,
      marginPct: 40,
      coveragePct: 50,
    });
    // Kỳ trước không có báo giá nào — chốt số 0, kể cả closeRatePct khi mẫu số (whole) bằng 0.
    expect(result.previous).toEqual({
      quotesCount: 0,
      confirmedCount: 0,
      closeRatePct: 0,
      revenueUsd: 0,
      grossMarginUsd: 0,
      marginPct: 0,
      coveragePct: 50,
    });

    expect(result.coverageSeason).toMatchObject({ id: '1', type: 'peak' });
    expect(result.coverage.regions).toHaveLength(2);
    expect(result.coverage.cells).toHaveLength(2);
    expect(result.coverage.cells.find((c) => c.regionId === 'aa-5')).toMatchObject({
      suppliersTotal: 1,
      suppliersApproved: 1,
      pct: 100,
    });
    expect(result.coverage.cells.find((c) => c.regionId === 'vr-9')).toMatchObject({
      suppliersTotal: 1,
      suppliersApproved: 0,
      pct: 0,
    });
    expect(result.coverageGaps).toEqual([
      { supplierId: '2', supplierName: 'Transport B', regionId: 'vr-9', serviceType: 'vehicle' },
    ]);

    expect(result.closeBySegment).toEqual([
      { segmentId: '1', sentCount: 2, confirmedCount: 1, closeRatePct: 50 },
    ]);

    expect(result.markup).toHaveLength(1);
    expect(result.markup[0]!.quotesCount).toBe(1);
    expect(result.markup[0]!.actualPct).toBeCloseTo((400 / 600) * 100);

    const monthlyJune = result.monthly.find((m) => m.month === '2026-06');
    expect(monthlyJune).toMatchObject({ revenueUsd: 1000, grossMarginUsd: 400, confirmedCount: 1 });

    expect(result.quotes.map((q) => q.id)).toEqual(['1', '2']);
    expect(result.quotes[0]).toMatchObject({ id: '1', code: 'BG-001', revenueUsd: 1000, grossMarginUsd: 400 });
    expect(result.quotes[1]).toMatchObject({
      id: '2',
      code: 'BG-002 · Bản sửa 1',
      revenueUsd: 100,
      grossMarginUsd: 60,
    });

    expect(repo.itemFiguresByServiceType).not.toHaveBeenCalled();
  });

  it('khoá theo serviceTypes thì dùng itemFiguresByServiceType thay cho tổng báo giá', async () => {
    const { service, repo } = setup({
      itemFiguresByServiceType: vi.fn().mockResolvedValue([{ quotationId: 1, revenue: 400, cost: 100 }]),
    });
    const result = await service.dashboard({
      period: 'month',
      anchorDate: '2026-06-15',
      serviceTypes: ['hotel'],
    });

    expect(repo.itemFiguresByServiceType).toHaveBeenCalledWith(fakeDb, [1, 2, 3], ['hotel']);
    // Chỉ báo giá #1 có dòng khớp loại dịch vụ 'hotel' → #2 và #3 bị loại khỏi phạm vi.
    expect(result.current.revenueUsd).toBe(400);
    expect(result.current.grossMarginUsd).toBe(300);
    expect(result.quotes.map((q) => q.id)).toEqual(['1']);
    // Bộ lọc NCC theo serviceTypes: chỉ còn NCC loại 'hotel' (ACCOMMODATION).
    expect(result.coverage.regions).toHaveLength(1);
    expect(result.coverageGaps).toEqual([]);
  });

  it('coverageSeason rơi vào mùa kế tiếp khi không có mùa phủ ngày neo hay cuối kỳ', async () => {
    const seasons = [
      {
        id: 2,
        code: 'S2',
        name: 'Mùa sau',
        seasonType: 'OFF_PEAK' as const,
        startDate: '2026-07-10',
        endDate: '2026-07-20',
        priority: 1,
        defaultSurchargePct: 0,
        disabled: false,
      },
    ];
    const { service } = setup({ seasons: vi.fn().mockResolvedValue(seasons) });
    const result = await service.dashboard({ period: 'month', anchorDate: '2026-06-15' });

    expect(result.coverageSeason).toMatchObject({ id: '2', type: 'off_peak' });
  });

  it('không có mùa nào hợp lệ thì coverageSeason null và không có coverageGaps', async () => {
    const { service } = setup({ seasons: vi.fn().mockResolvedValue([]) });
    const result = await service.dashboard({ period: 'month', anchorDate: '2026-06-15' });

    expect(result.coverageSeason).toBeNull();
    expect(result.coverageGaps).toEqual([]);
    expect(result.current.coveragePct).toBe(0);
  });

  it('fallback về quốc gia (country) khi NCC chưa gắn areaId hoặc vehicleRegionId (#64)', async () => {
    const { service } = setup({
      suppliers: vi.fn().mockResolvedValue([
        {
          id: 3,
          serviceCategory: 'ACCOMMODATION',
          areaId: null,
          areaCode: null,
          areaName: null,
          vehicleRegionId: null,
          vehicleRegionCode: null,
          vehicleRegionName: null,
          countryId: 1,
          countryCode: 'VN',
          countryName: 'Việt Nam',
          supplierName: 'Hotel VN',
        },
      ]),
      approvedSheets: vi.fn().mockResolvedValue([{ supplierId: 3, seasonId: 1 }]),
    });
    const result = await service.dashboard({ period: 'month', anchorDate: '2026-06-15' });

    expect(result.coverage.regions).toEqual([{ id: 'co-1', code: 'VN', name: 'Việt Nam' }]);
    expect(result.coverage.cells).toEqual([
      { regionId: 'co-1', seasonId: '1', suppliersTotal: 1, suppliersApproved: 1, pct: 100 },
    ]);
    expect(result.current.coveragePct).toBe(100);
  });
});
