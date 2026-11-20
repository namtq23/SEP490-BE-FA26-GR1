import { describe, expect, it, vi } from 'vitest';
import { fakeDb, fakeTxRunner } from '../../../test/helpers/fakes.js';
import { BusinessRuleError, NotFoundError } from '../../shared/errors/index.js';
import type { QuotationItemsRepository } from './quotation-items.repository.js';
import type { QuotationVersioningRepository } from './quotation-versioning.repository.js';
import type { QuotationsRepository } from './quotations.repository.js';
import { createQuotationsService, generateQuotationNumber } from './quotations.service.js';
vi.mock('./quotation-itinerary.repository.js', () => ({
  cloneQuotationTour: vi.fn().mockResolvedValue({ tourId: 99, mapping: new Map() }),
}));
vi.mock('./quotation-display.repository.js', () => ({
  quotationDisplayRepository: {
    itinerary: vi.fn().mockResolvedValue([]),
    items: vi.fn().mockResolvedValue([]),
  },
}));

const header = {
  id: 10,
  quotationNumber: 'BG-1',
  versionNumber: 1,
  status: 'DRAFT',
  sentAt: null,
  deletedAt: null,
  currencyCode: 'USD',
};

function setup(h: object = header) {
  const quotations = {
    findById: vi.fn().mockResolvedValue(h),
    findRaw: vi.fn().mockResolvedValue({ ...h, tourId: 1, validUntil: '2026-11-30' }),
    list: vi.fn().mockResolvedValue({ rows: [], total: 0 }),
    insert: vi.fn().mockResolvedValue(11),
    update: vi.fn(),
    nextVersionNumber: vi.fn().mockResolvedValue(3),
    send: vi.fn(),
    review: vi.fn(),
    confirm: vi.fn(),
    listStatusHistory: vi.fn().mockResolvedValue([]),
    listOptionTotals: vi.fn().mockResolvedValue([]),
    listDailyTotals: vi.fn().mockResolvedValue([]),
  } as unknown as QuotationsRepository;
  const items = {
    listItems: vi.fn().mockResolvedValue([]),
    listOptionItems: vi.fn().mockResolvedValue([]),
    listPaxTiers: vi.fn().mockResolvedValue([]),
    listTerms: vi.fn().mockResolvedValue([]),
  } as unknown as QuotationItemsRepository;
  const versioning = { copyChildren: vi.fn() } as unknown as QuotationVersioningRepository;
  const tx = fakeTxRunner();
  const service = createQuotationsService({
    db: fakeDb,
    runInTx: tx.runInTx,
    quotations,
    items,
    versioning,
    now: () => new Date('2026-10-12T00:00:00Z'),
  });
  return { service, quotations, versioning, tx };
}

describe('quotations.service', () => {
  it('generates quotation numbers like BG-YYYYMMDD-XXXX', () => {
    expect(generateQuotationNumber(new Date('2026-10-12T00:00:00Z'))).toMatch(/^BG-20261012-[0-9A-F]{4}$/);
  });

  it('maps createdBy=me to the current user', async () => {
    const { service, quotations } = setup();
    await service.list(42, { page: 1, pageSize: 20, createdBy: 'me' });
    expect(quotations.list).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ createdById: 42 }),
    );
  });

  it('creates the header with created_by = actor and an auto number', async () => {
    const { service, quotations, tx } = setup();
    await service.create(42, {
      tourId: 1,
      partnerAgentId: 1,
      marketSegmentId: 1,
      startDate: '2026-12-10',
      endDate: '2026-12-12',
      payingGuestCount: 20,
      focGuestCount: 1,
      currencyCode: 'USD',
      exchangeRateBaseCurrency: 'VND',
      exchangeRate: 26000,
      isNoShopping: false,
      validUntil: '2026-11-30',
    });
    expect(quotations.insert).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ createdBy: 42, quotationNumber: expect.stringMatching(/^BG-20261012-/) }),
    );
    expect(tx.actors).toEqual([42]);
  });

  it('refuses to edit a sent quotation', async () => {
    const { service, quotations } = setup({ ...header, status: 'SENT', sentAt: new Date() });
    await expect(service.update(42, 10, { payingGuestCount: 25 })).rejects.toThrow(BusinessRuleError);
    expect(quotations.update).not.toHaveBeenCalled();
  });

  it('soft-deletes the creator draft only', async () => {
    const { service, quotations, tx } = setup({ ...header, createdBy: 2 });
    await service.remove(2, 10);
    expect(tx.actors).toEqual([2]);
    expect(quotations.update).toHaveBeenCalledWith(expect.anything(), 10, {
      deletedAt: new Date('2026-10-12T00:00:00Z'),
    });
    await expect(service.remove(9, 10)).rejects.toMatchObject({ statusCode: 403 });
  });
  it('refuses to delete a sent quotation', async () => {
    const { service, quotations } = setup({ ...header, createdBy: 2, status: 'SENT', sentAt: new Date() });
    await expect(service.remove(2, 10)).rejects.toMatchObject({ statusCode: 422 });
    expect(quotations.update).not.toHaveBeenCalled();
  });
  it('returns 404 for soft-deleted quotations', async () => {
    const { service } = setup({ ...header, deletedAt: new Date() });
    await expect(service.get(10)).rejects.toThrow(NotFoundError);
  });

  it('creates a new DRAFT version with version+1 and copies children in the same transaction', async () => {
    const { service, quotations, versioning, tx } = setup({ ...header, status: 'SENT', sentAt: new Date() });
    await service.createVersion(42, 10, { validUntil: '2026-12-01' });
    expect(quotations.insert).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ versionNumber: 3, status: 'DRAFT', createdBy: 42, validUntil: '2026-12-01' }),
    );
    expect(versioning.copyChildren).toHaveBeenCalledWith(expect.anything(), 10, 11, expect.any(Map));
    expect(tx.actors).toEqual([42]);
  });

  it('sends through the DB function inside a transaction', async () => {
    const { service, quotations } = setup();
    await service.send(42, 10);
    expect(quotations.send).toHaveBeenCalledWith(expect.anything(), 10, undefined);
  });

  it('passes the reason to send/review/confirm', async () => {
    const sent = { ...header, status: 'SENT', sentAt: new Date() };
    const a = setup();
    await a.service.send(42, 10, 'Gửi lần đầu');
    expect(a.quotations.send).toHaveBeenCalledWith(expect.anything(), 10, 'Gửi lần đầu');

    const b = setup(sent);
    await b.service.review(42, 10, 'Đối tác đang cân nhắc');
    expect(b.quotations.review).toHaveBeenCalledWith(expect.anything(), 10, 'Đối tác đang cân nhắc');

    const c = setup({ ...sent, status: 'UNDER_REVIEW' });
    await c.service.confirm(42, 10, 'Đối tác đồng ý');
    expect(c.quotations.confirm).toHaveBeenCalledWith(expect.anything(), 10, 'Đối tác đồng ý');
  });

  it('refuses to mark a quotation under review unless it was sent', async () => {
    const { service, quotations } = setup();
    await expect(service.review(42, 10)).rejects.toThrow(BusinessRuleError);
    expect(quotations.review).not.toHaveBeenCalled();
  });
});
