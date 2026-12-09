import type { Kysely } from 'kysely';
import { describe, expect, it, vi } from 'vitest';
import { fakeDb } from '../../../test/helpers/fakes.js';
import type { DB } from '../../db/database.js';
import { BusinessRuleError } from '../../shared/errors/index.js';
import type { TourPriceEstimateRepository } from './tour-price-estimate.repository.js';
import { createTourPriceEstimateService, focFor, splitGroup } from './tour-price-estimate.service.js';
import { createTourQuotationService } from './tour-quotation.service.js';

const db = fakeDb as unknown as Kysely<DB>;

const days = vi.fn();
vi.mock('./tours.repository.js', () => ({ toursRepository: { days: (...a: unknown[]) => days(...a) } }));

const vehicleChoices = vi.fn().mockResolvedValue([]);
vi.mock('./tour-quotation.repository.js', () => ({
  tourQuotationRepository: { vehicleChoices: (...a: unknown[]) => vehicleChoices(...a) },
}));

vi.mock('./tour-quotation.service.js', async (importOriginal) => {
  const actual = await importOriginal();
  return { ...(actual as object), createTourQuotationService: vi.fn() };
});

describe('focFor', () => {
  it('1 FOC mỗi 15 khách trả tiền, làm tròn xuống', () => {
    expect(focFor(0)).toBe(0);
    expect(focFor(14)).toBe(0);
    expect(focFor(15)).toBe(1);
    expect(focFor(29)).toBe(1);
    expect(focFor(30)).toBe(2);
  });
});

describe('splitGroup', () => {
  it('tổng số người của yêu cầu đã gồm FOC: tách 1 FOC cho mỗi 15 khách trả tiền', () => {
    expect(splitGroup(20)).toEqual({ paying: 19, foc: 1 });
    expect(splitGroup(15)).toEqual({ paying: 15, foc: 0 });
    expect(splitGroup(16)).toEqual({ paying: 15, foc: 1 });
    expect(splitGroup(32)).toEqual({ paying: 30, foc: 2 });
    expect(splitGroup(31)).toEqual({ paying: 30, foc: 1 });
    expect(splitGroup(0)).toEqual({ paying: 0, foc: 0 });
  });
});

const baseInput = {
  tourId: 1,
  partnerAgentId: 2,
  marketSegmentId: 3,
  startDate: '2026-08-01',
  adultCount: 18,
  childCount: 2,
};

function setup(overrides: Partial<Record<keyof TourPriceEstimateRepository, unknown>> = {}) {
  const repo = {
    segment: vi.fn().mockResolvedValue({ id: 3, markupMin: 10, markupMax: 20 }),
    latestUsdRate: vi.fn().mockResolvedValue(24000),
    ...overrides,
  } as unknown as TourPriceEstimateRepository;
  const service = createTourPriceEstimateService({ db, repo });
  return { service, repo };
}

describe('tour-price-estimate.service estimate()', () => {
  it('chỉ có trẻ em (không người lớn) thì coi như thiếu số khách', async () => {
    const { service, repo } = setup();
    const result = await service.estimate(7, { ...baseInput, adultCount: 0, childCount: 3 });
    expect(result).toEqual({ estimate: null, error: 'Thiếu số khách' });
    expect(repo.segment).not.toHaveBeenCalled();
  });

  it('thiếu số khách thì báo lỗi ngay, không gọi repo', async () => {
    const { service, repo } = setup();
    const result = await service.estimate(7, { ...baseInput, adultCount: 0, childCount: 0 });
    expect(result).toEqual({ estimate: null, error: 'Thiếu số khách' });
    expect(repo.segment).not.toHaveBeenCalled();
  });

  it('không tìm thấy phân khúc thì báo lỗi', async () => {
    const { service } = setup({ segment: vi.fn().mockResolvedValue(undefined) });
    const result = await service.estimate(7, baseInput);
    expect(result).toEqual({ estimate: null, error: 'Thiếu phân khúc thị trường' });
  });

  it('không có tỷ giá USD (null) thì báo lỗi', async () => {
    const { service } = setup({ latestUsdRate: vi.fn().mockResolvedValue(null) });
    const result = await service.estimate(7, baseInput);
    expect(result).toEqual({ estimate: null, error: 'Thiếu tỷ giá USD' });
  });

  it('tỷ giá USD bằng 0 cũng coi là thiếu tỷ giá', async () => {
    const { service } = setup({ latestUsdRate: vi.fn().mockResolvedValue(0) });
    const result = await service.estimate(7, baseInput);
    expect(result).toEqual({ estimate: null, error: 'Thiếu tỷ giá USD' });
  });

  it('có exchangeRate truyền vào thì không gọi latestUsdRate', async () => {
    days.mockResolvedValue([]);
    const create = vi.fn().mockResolvedValue({ pricePerPerson: 50, totalAmount: 1050, unpricedItemIds: [] });
    vi.mocked(createTourQuotationService).mockReturnValue({ create } as unknown as ReturnType<
      typeof createTourQuotationService
    >);
    const { service, repo } = setup();
    await service.estimate(7, { ...baseInput, exchangeRate: 23500 });
    expect(repo.latestUsdRate).not.toHaveBeenCalled();
  });

  it('tính giá ước tính thành công: số người lớn là tổng đã gồm FOC, markup, tỷ giá, số dòng chưa khớp giá', async () => {
    days.mockResolvedValue([
      {
        dayNumber: 1,
        items: [
          { id: 100, serviceCategory: 'ACCOMMODATION', unit: null, vehicleRouteId: null },
          { id: 101, serviceCategory: 'TRANSPORT', unit: null, vehicleRouteId: 55 },
          { id: 102, serviceCategory: 'VISA', unit: null, vehicleRouteId: null },
        ],
      },
    ]);
    vehicleChoices.mockResolvedValue([{ seats: 29 }, { seats: 16 }]);
    const create = vi
      .fn()
      .mockResolvedValue({ pricePerPerson: 61.6, totalAmount: 1232, unpricedItemIds: [] });
    vi.mocked(createTourQuotationService).mockReturnValue({ create } as unknown as ReturnType<
      typeof createTourQuotationService
    >);

    const { service } = setup();
    const result = await service.estimate(7, { ...baseInput, adultCount: 18, childCount: 2 });

    expect(result.error).toBeNull();
    expect(result.estimate).toEqual({
      pricePerPerson: 61.6,
      totalAmount: 1232,
      currency: 'USD',
      paying: 17,
      foc: 1,
      markupPercent: 10,
      exchangeRate: 24000,
      missingPriceCount: 0,
    });
    expect(create).toHaveBeenCalledTimes(1);
    const [actorId, tourId, body] = create.mock.calls[0]!;
    expect(actorId).toBe(7);
    expect(tourId).toBe(1);
    expect(body).toMatchObject({
      payingGuestCount: 17,
      focGuestCount: 1,
      currencyCode: 'USD',
      exchangeRate: 24000,
      markupPercent: 10,
    });
    // Dòng visa bị loại khỏi báo giá (UC-D09); xe chọn loại ghế nhỏ nhất đủ chỗ (đoàn 18 người = 17 trả tiền + 1 FOC, cộng 1 HDV = 19).
    expect(body.items).toHaveLength(2);
    expect(body.items.find((i: { tourItemId: number }) => i.tourItemId === 101)).toMatchObject({
      quantity: 1,
    });
  });

  it('báo giá có dòng chưa khớp giá thì missingPriceCount phản ánh đúng', async () => {
    days.mockResolvedValue([]);
    const create = vi
      .fn()
      .mockResolvedValue({ pricePerPerson: 40, totalAmount: 800, unpricedItemIds: [5, 6] });
    vi.mocked(createTourQuotationService).mockReturnValue({ create } as unknown as ReturnType<
      typeof createTourQuotationService
    >);
    const { service } = setup();
    const result = await service.estimate(7, baseInput);
    expect(result.estimate?.missingPriceCount).toBe(2);
  });

  it('lỗi nghiệp vụ (422) khi tạo thử báo giá thì trả về error, không chặn gợi ý', async () => {
    days.mockResolvedValue([]);
    const create = vi.fn().mockRejectedValue(new BusinessRuleError('Tour thiếu ngày'));
    vi.mocked(createTourQuotationService).mockReturnValue({ create } as unknown as ReturnType<
      typeof createTourQuotationService
    >);
    const { service } = setup();
    const result = await service.estimate(7, baseInput);
    expect(result).toEqual({ estimate: null, error: 'Tour thiếu ngày' });
  });

  it('lỗi hệ thống (không phải lỗi nghiệp vụ) thì bắn tiếp cho tầng trên', async () => {
    days.mockResolvedValue([]);
    const create = vi.fn().mockRejectedValue(new Error('boom'));
    vi.mocked(createTourQuotationService).mockReturnValue({ create } as unknown as ReturnType<
      typeof createTourQuotationService
    >);
    const { service } = setup();
    await expect(service.estimate(7, baseInput)).rejects.toThrow('boom');
  });
});
