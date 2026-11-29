import { describe, expect, it, vi, beforeEach } from 'vitest';
import { fakeDb, fakeTxRunner } from '../../../test/helpers/fakes.js';
import { NotFoundError, BusinessRuleError } from '../../shared/errors/index.js';

vi.mock('./tours.repository.js', () => ({
  toursRepository: {
    find: vi.fn(),
    days: vi.fn(),
    lock: vi.fn(),
  },
}));
vi.mock('./tour-quotation.repository.js', () => ({
  tourQuotationRepository: {
    eligiblePrices: vi.fn(),
    matchPrice: vi.fn(),
    vehicleChoices: vi.fn(),
    partner: vi.fn(),
    segment: vi.fn(),
    price: vi.fn(),
    dropItems: vi.fn(),
    setGroupCode: vi.fn(),
    linkPrice: vi.fn(),
    flight: vi.fn(),
    forTemplate: vi.fn(),
  },
}));
vi.mock('../quotations/quotation-itinerary.repository.js', () => ({
  cloneQuotationTour: vi.fn(),
}));
vi.mock('../quotations/quotations.repository.js', () => ({
  quotationsRepository: { insert: vi.fn() },
}));
vi.mock('../quotations/quotation-items.repository.js', () => ({
  quotationItemsRepository: { insertItem: vi.fn() },
}));
vi.mock('../quotations/quotation-detail.js', () => ({
  loadQuotationDetail: vi.fn(),
}));
vi.mock('../quotations/quotation-repricing.js', () => ({
  repriceQuotation: vi.fn(),
}));
vi.mock('./quotation-drafts.repository.js', () => ({
  quotationDraftsRepository: { remove: vi.fn() },
}));
// #85: báo giá chốt tỷ giá VND/USD của kỳ chứa ngày lập (đọc DB) — mock để test không chạm DB giả.
vi.mock('../catalog/exchange-rates.service.js', () => ({
  requireQuoteRate: vi.fn().mockResolvedValue(26000),
}));

import { createTourQuotationService, addTourDays } from './tour-quotation.service.js';
import { toursRepository as tours } from './tours.repository.js';
import { tourQuotationRepository as repo } from './tour-quotation.repository.js';
import { cloneQuotationTour } from '../quotations/quotation-itinerary.repository.js';
import { quotationsRepository as quotations } from '../quotations/quotations.repository.js';
import { quotationItemsRepository as items } from '../quotations/quotation-items.repository.js';
import { loadQuotationDetail } from '../quotations/quotation-detail.js';
import { repriceQuotation } from '../quotations/quotation-repricing.js';
import { quotationDraftsRepository as drafts } from './quotation-drafts.repository.js';

function setup() {
  const tx = fakeTxRunner();
  const service = createTourQuotationService(fakeDb, tx.runInTx, async () => undefined);
  return { service, tx };
}

describe('addTourDays', () => {
  it('advances the date by the given number of days', () => {
    expect(addTourDays('2027-01-25', 0)).toBe('2027-01-25');
    expect(addTourDays('2027-01-25', 1)).toBe('2027-01-26');
  });
  it('rolls over month/year boundaries', () => {
    expect(addTourDays('2027-01-31', 1)).toBe('2027-02-01');
    expect(addTourDays('2026-12-31', 1)).toBe('2027-01-01');
  });
  it('supports negative offsets', () => {
    expect(addTourDays('2027-01-01', -1)).toBe('2026-12-31');
  });
});

describe('tour quotation: list', () => {
  beforeEach(() => vi.clearAllMocks());
  it('throws NotFoundError when the template is not visible to the actor', async () => {
    (tours.find as ReturnType<typeof vi.fn>).mockResolvedValue(undefined);
    const { service } = setup();
    await expect(service.list(1, 99)).rejects.toThrow(NotFoundError);
  });
  it('returns the quotations generated from the template', async () => {
    (tours.find as ReturnType<typeof vi.fn>).mockResolvedValue({ id: 99 });
    (repo.forTemplate as ReturnType<typeof vi.fn>).mockResolvedValue([{ id: 1, quotationNumber: 'BG-1' }]);
    const { service } = setup();
    const result = await service.list(1, 99);
    expect(result).toEqual([{ id: 1, quotationNumber: 'BG-1' }]);
    expect(repo.forTemplate).toHaveBeenCalledWith(fakeDb, 1, 99);
  });
});

describe('tour quotation: preview', () => {
  beforeEach(() => vi.clearAllMocks());
  it('throws NotFoundError when the template is not visible to the actor', async () => {
    (tours.find as ReturnType<typeof vi.fn>).mockResolvedValue(undefined);
    const { service } = setup();
    await expect(
      service.preview(1, 99, { startDate: '2027-01-25', marketSegmentId: 1 } as never),
    ).rejects.toThrow(NotFoundError);
  });
  it('throws BusinessRuleError when the market segment is disabled/missing', async () => {
    (tours.find as ReturnType<typeof vi.fn>).mockResolvedValue({ id: 99 });
    (repo.segment as ReturnType<typeof vi.fn>).mockResolvedValue(undefined);
    const { service } = setup();
    await expect(
      service.preview(1, 99, { startDate: '2027-01-25', marketSegmentId: 1 } as never),
    ).rejects.toThrow(BusinessRuleError);
  });
  it('skips visa line items and never looks up their price', async () => {
    (tours.find as ReturnType<typeof vi.fn>).mockResolvedValue({ id: 99 });
    (repo.segment as ReturnType<typeof vi.fn>).mockResolvedValue({ id: 1 });
    (tours.days as ReturnType<typeof vi.fn>).mockResolvedValue([
      {
        dayNumber: 1,
        items: [
          {
            id: 1,
            serviceCategory: 'VISA',
            roomTypeId: null,
            menuPackageId: null,
            ticketTypeId: null,
            vehicleRouteId: null,
            vehicleTypeId: null,
            visaServiceId: 5,
          },
        ],
      },
    ]);
    const { service } = setup();
    const result = await service.preview(1, 99, { startDate: '2027-01-25', marketSegmentId: 1 } as never);
    expect(result).toEqual([]);
    expect(repo.eligiblePrices).not.toHaveBeenCalled();
  });
  it('marks an unlinked service NO_LINK without querying prices', async () => {
    (tours.find as ReturnType<typeof vi.fn>).mockResolvedValue({ id: 99 });
    (repo.segment as ReturnType<typeof vi.fn>).mockResolvedValue({ id: 1 });
    (tours.days as ReturnType<typeof vi.fn>).mockResolvedValue([
      {
        dayNumber: 1,
        items: [
          {
            id: 2,
            serviceCategory: 'DINING',
            roomTypeId: null,
            menuPackageId: null,
            ticketTypeId: null,
            vehicleRouteId: null,
            vehicleTypeId: null,
            visaServiceId: null,
          },
        ],
      },
    ]);
    const { service } = setup();
    const [result] = await service.preview(1, 99, { startDate: '2027-01-25', marketSegmentId: 1 } as never);
    expect(result).toMatchObject({ tourItemId: 2, status: 'NO_LINK', price: null, suggestion: null });
    expect(repo.eligiblePrices).not.toHaveBeenCalled();
  });
  it('queries eligible prices for a linked service and classifies a priced match', async () => {
    (tours.find as ReturnType<typeof vi.fn>).mockResolvedValue({ id: 99 });
    (repo.segment as ReturnType<typeof vi.fn>).mockResolvedValue({ id: 1 });
    (tours.days as ReturnType<typeof vi.fn>).mockResolvedValue([
      {
        dayNumber: 1,
        items: [
          {
            id: 3,
            serviceCategory: 'DINING',
            roomTypeId: null,
            menuPackageId: 7,
            ticketTypeId: null,
            vehicleRouteId: null,
            vehicleTypeId: null,
            visaServiceId: null,
          },
        ],
      },
    ]);
    (repo.eligiblePrices as ReturnType<typeof vi.fn>).mockResolvedValue([
      { id: 10, netPrice: 50, currencyCode: 'USD', pricingUnit: 'MEAL', supplierName: 'NCC A' },
    ]);
    const { service } = setup();
    const [result] = await service.preview(1, 99, {
      startDate: '2027-01-25',
      marketSegmentId: 1,
      payingGuestCount: 10,
      focGuestCount: 0,
    } as never);
    expect(repo.eligiblePrices).toHaveBeenCalledWith(
      fakeDb,
      expect.objectContaining({ id: 3 }),
      '2027-01-25',
      1,
    );
    expect(result).toMatchObject({ tourItemId: 3, status: 'PRICED' });
    expect(result!.price).toEqual({
      id: 10,
      netPrice: 50,
      currencyCode: 'USD',
      pricingUnit: 'MEAL',
      supplierName: 'NCC A',
    });
  });
});

describe('tour quotation: create', () => {
  beforeEach(() => vi.clearAllMocks());
  const baseInput = {
    partnerAgentId: 1,
    marketSegmentId: 1,
    startDate: '2027-01-25',
    currencyCode: 'USD',
    items: [] as never[],
    flightInfo: null,
  };
  it('throws NotFoundError when the template is not visible to the actor', async () => {
    (tours.find as ReturnType<typeof vi.fn>).mockResolvedValue(undefined);
    const { service } = setup();
    await expect(service.create(1, 99, baseInput as never)).rejects.toThrow(NotFoundError);
  });
  it('rejects an archived template', async () => {
    (tours.find as ReturnType<typeof vi.fn>).mockResolvedValue({
      id: 99,
      status: 'ARCHIVED',
      durationDays: 1,
    });
    const { service } = setup();
    await expect(service.create(1, 99, baseInput as never)).rejects.toThrow(BusinessRuleError);
  });
  it('rejects a partner that does not exist', async () => {
    (tours.find as ReturnType<typeof vi.fn>).mockResolvedValue({ id: 99, status: 'ACTIVE', durationDays: 1 });
    (repo.partner as ReturnType<typeof vi.fn>).mockResolvedValue(undefined);
    const { service } = setup();
    await expect(service.create(1, 99, baseInput as never)).rejects.toThrow(BusinessRuleError);
  });
  it('rejects a disabled/missing market segment', async () => {
    (tours.find as ReturnType<typeof vi.fn>).mockResolvedValue({ id: 99, status: 'ACTIVE', durationDays: 1 });
    (repo.partner as ReturnType<typeof vi.fn>).mockResolvedValue({ id: 1 });
    (repo.segment as ReturnType<typeof vi.fn>).mockResolvedValue(undefined);
    const { service } = setup();
    await expect(service.create(1, 99, baseInput as never)).rejects.toThrow(BusinessRuleError);
  });
  it('rejects when the tour does not yet have all its days configured', async () => {
    (tours.find as ReturnType<typeof vi.fn>).mockResolvedValue({ id: 99, status: 'ACTIVE', durationDays: 2 });
    (repo.partner as ReturnType<typeof vi.fn>).mockResolvedValue({ id: 1 });
    (repo.segment as ReturnType<typeof vi.fn>).mockResolvedValue({ id: 1 });
    (tours.days as ReturnType<typeof vi.fn>).mockResolvedValue([{ dayNumber: 1, items: [] }]);
    const { service } = setup();
    await expect(service.create(1, 99, baseInput as never)).rejects.toThrow(BusinessRuleError);
  });
  it('rejects when a planned service has not been classified', async () => {
    (tours.find as ReturnType<typeof vi.fn>).mockResolvedValue({ id: 99, status: 'ACTIVE', durationDays: 1 });
    (repo.partner as ReturnType<typeof vi.fn>).mockResolvedValue({ id: 1 });
    (repo.segment as ReturnType<typeof vi.fn>).mockResolvedValue({ id: 1 });
    (tours.days as ReturnType<typeof vi.fn>).mockResolvedValue([
      { dayNumber: 1, items: [{ id: 1, serviceCategory: null, description: 'A' }] },
    ]);
    const { service } = setup();
    await expect(service.create(1, 99, baseInput as never)).rejects.toThrow(BusinessRuleError);
  });
  it('rejects a service description longer than 200 characters', async () => {
    (tours.find as ReturnType<typeof vi.fn>).mockResolvedValue({ id: 99, status: 'ACTIVE', durationDays: 1 });
    (repo.partner as ReturnType<typeof vi.fn>).mockResolvedValue({ id: 1 });
    (repo.segment as ReturnType<typeof vi.fn>).mockResolvedValue({ id: 1 });
    (tours.days as ReturnType<typeof vi.fn>).mockResolvedValue([
      { dayNumber: 1, items: [{ id: 1, serviceCategory: 'DINING', description: 'A'.repeat(201) }] },
    ]);
    const { service } = setup();
    await expect(service.create(1, 99, baseInput as never)).rejects.toThrow(BusinessRuleError);
  });
  it('rejects when the submitted item list no longer matches the planned services', async () => {
    (tours.find as ReturnType<typeof vi.fn>).mockResolvedValue({ id: 99, status: 'ACTIVE', durationDays: 1 });
    (repo.partner as ReturnType<typeof vi.fn>).mockResolvedValue({ id: 1 });
    (repo.segment as ReturnType<typeof vi.fn>).mockResolvedValue({ id: 1 });
    (tours.days as ReturnType<typeof vi.fn>).mockResolvedValue([
      { dayNumber: 1, items: [{ id: 1, serviceCategory: 'DINING', description: 'Lunch' }] },
    ]);
    const { service } = setup();
    await expect(service.create(1, 99, { ...baseInput, items: [] } as never)).rejects.toThrow(
      BusinessRuleError,
    );
  });
  it('builds a quotation from the template on the happy path', async () => {
    (tours.find as ReturnType<typeof vi.fn>).mockResolvedValue({ id: 99, status: 'ACTIVE', durationDays: 1 });
    (repo.partner as ReturnType<typeof vi.fn>).mockResolvedValue({ id: 1 });
    (repo.segment as ReturnType<typeof vi.fn>).mockResolvedValue({ id: 1 });
    (tours.days as ReturnType<typeof vi.fn>).mockResolvedValue([
      {
        dayNumber: 1,
        items: [
          {
            id: 1,
            serviceCategory: 'DINING',
            description: 'Lunch',
            servicePriceId: null,
          },
        ],
      },
    ]);
    (cloneQuotationTour as ReturnType<typeof vi.fn>).mockResolvedValue({
      tourId: 5,
      mapping: new Map([[1, 101]]),
    });
    (repo.matchPrice as ReturnType<typeof vi.fn>).mockResolvedValue(undefined);
    (quotations.insert as ReturnType<typeof vi.fn>).mockResolvedValue(555);
    (items.insertItem as ReturnType<typeof vi.fn>).mockResolvedValue(1);
    (loadQuotationDetail as ReturnType<typeof vi.fn>).mockResolvedValue({ id: 555 });
    const { service, tx } = setup();
    const input = {
      ...baseInput,
      items: [
        {
          tourItemId: 1,
          unit: 'KHACH',
          quantity: 10,
          supplierFocQuantity: 0,
          occurrenceCount: 1,
          servicePriceId: null,
        },
      ],
    };
    const result = await service.create(7, 99, input as never);
    expect(result).toEqual({ id: 555 });
    expect(tx.actors).toEqual([7]);
    expect(quotations.insert).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ tourId: 5, createdBy: 7, exchangeRate: 26000 }),
    );
    expect(items.insertItem).toHaveBeenCalledTimes(1);
    expect(repriceQuotation).toHaveBeenCalledWith(expect.anything(), 555);
    expect(drafts.remove).toHaveBeenCalledWith(expect.anything(), 7, 99);
  });
});
