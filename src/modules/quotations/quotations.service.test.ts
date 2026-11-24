import { describe, expect, it, vi } from 'vitest';
import { fakeDb, fakeTxRunner } from '../../../test/helpers/fakes.js';
import { BusinessRuleError, ConflictError, NotFoundError } from '../../shared/errors/index.js';
import type { QuotationItemsRepository } from './quotation-items.repository.js';
import type { QuotationVersioningRepository } from './quotation-versioning.repository.js';
import type { QuotationsRepository } from './quotations.repository.js';
import { createQuotationsService, generateQuotationNumber } from './quotations.service.js';
import type * as HistoryModule from './quotation-history.repository.js';
import { quotationHistoryRepository } from './quotation-history.repository.js';
import { singleSupplementState } from './quotation-single-supplement.js';
import { quotationApprovalRepository as approvalRepo } from './quotation-approval.repository.js';
vi.mock('./quotation-itinerary.repository.js', () => ({
  cloneQuotationTour: vi.fn().mockResolvedValue({ tourId: 99, mapping: new Map() }),
}));
vi.mock('./quotation-history.repository.js', async (importOriginal) => ({
  ...(await importOriginal<typeof HistoryModule>()),
  quotationHistoryRepository: {
    lock: vi.fn(),
    list: vi.fn().mockResolvedValue([]),
    applied: vi.fn(),
    select: vi.fn(),
  },
}));
vi.mock('./quotation-pricing-context.repository.js', () => ({
  quotationPricingContextRepository: {
    adjustments: vi.fn().mockResolvedValue([]),
    copyAdjustments: vi.fn(),
  },
}));
vi.mock('./quotation-repricing.js', () => ({ repriceQuotation: vi.fn() }));
vi.mock('./quotation-approval.repository.js', () => ({
  quotationApprovalRepository: {
    lock: vi.fn(async () => ({ approvalStatus: 'NONE' })),
    setStatus: vi.fn(),
    log: vi.fn(),
    markSending: vi.fn(),
  },
}));
vi.mock('./quotation-single-supplement.js', () => ({ singleSupplementState: vi.fn() }));
vi.mock('./quotation-pax-tiers.js', () => ({
  quotationPaxTiers: vi.fn().mockResolvedValue({
    quotationId: 10,
    currencyCode: 'USD',
    usingDefaultTiers: true,
    marginFloorPct: 12,
    options: [{ code: 'A', name: 'Báo giá', isSelected: true }],
    tiers: [
      {
        min: 10,
        max: 14,
        paying: 10,
        foc: 0,
        cells: [{ code: 'A', pricePerPerson: 160.72, marginPct: 20, totalAmount: 1607.2, belowFloor: false }],
        notes: [],
      },
    ],
  }),
}));
vi.mock('./quotation-display.repository.js', () => ({
  quotationDisplayRepository: {
    itinerary: vi.fn().mockResolvedValue([]),
    items: vi.fn().mockResolvedValue([]),
  },
}));

const header = {
  createdBy: 42,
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
    confirm: vi.fn(),
    cancel: vi.fn(),
    setFulfilmentStage: vi.fn(),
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
    await service.createVersion(42, 10, { validUntil: '2026-12-01', reason: '  Khách đổi khách sạn  ' });
    expect(quotations.insert).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({
        versionNumber: 3,
        status: 'DRAFT',
        createdBy: 42,
        validUntil: '2026-12-01',
        versionReason: 'Khách đổi khách sạn',
      }),
    );
    expect(versioning.copyChildren).toHaveBeenCalledWith(expect.anything(), 10, 11, expect.any(Map));
    expect(tx.actors).toEqual([42]);
  });

  it('does not inherit the source version reason when an older client omits it', async () => {
    const { service, quotations } = setup({ ...header, versionReason: 'Lý do của bản nguồn' });
    await service.createVersion(42, 10, {});
    expect(quotations.insert).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ versionReason: null }),
    );
  });

  it('duplicates into a NEW quotation: new number, v1, DRAFT, fresh validity, children copied', async () => {
    const { service, quotations, versioning, tx } = setup({
      ...header,
      status: 'CANCELLED',
      sentAt: new Date(),
      createdAt: new Date('2026-09-01T00:00:00Z'),
      validUntil: '2026-09-15',
      pricingDate: '2026-09-01',
    });
    await service.duplicate(42, 10);
    const inserted = vi.mocked(quotations.insert).mock.calls[0]![1];
    expect(inserted).toMatchObject({
      quotationNumber: expect.stringMatching(/^BG-20261012-/),
      versionNumber: 1,
      versionReason: null,
      status: 'DRAFT',
      createdBy: 42,
      validUntil: '2026-10-26', // 14 ngày hiệu lực như bản gốc, tính từ hôm nay
    });
    expect(inserted).not.toHaveProperty('pricingDate'); // DB đặt hôm nay
    expect(versioning.copyChildren).toHaveBeenCalledWith(expect.anything(), 10, 11, expect.any(Map));
    expect(tx.actors).toEqual([42]);
  });

  it('only the creator duplicates a quotation', async () => {
    const { service, quotations } = setup();
    await expect(service.duplicate(7, 10)).rejects.toMatchObject({ statusCode: 403 });
    expect(quotations.insert).not.toHaveBeenCalled();
  });

  const supplement = (over: { auto: number; manual: number | null }) =>
    vi.mocked(singleSupplementState).mockResolvedValue({
      ...over,
      effective: over.manual ?? over.auto,
      source: over.manual === null ? 'AUTO' : 'MANUAL',
      byOption: [],
    });

  it('sends through the DB function with a customer-safe pax tier table', async () => {
    supplement({ auto: 0, manual: null });
    const { service, quotations } = setup();
    await service.send({ id: 42, canSendDirect: true }, 10);
    // Không lãi, cờ dưới sàn hay ghi chú xe; chỉ giá/khách theo phương án và bậc.
    expect(quotations.send).toHaveBeenCalledWith(expect.anything(), 10, {
      currency: 'USD',
      options: [{ code: 'A', name: 'Báo giá' }],
      rows: [{ min: 10, max: 14, foc: 0, cells: [{ code: 'A', price_per_person: 160.72 }] }],
    });
  });

  it('chốt phụ thu phòng đơn tự tính vào báo giá trước khi gửi', async () => {
    supplement({ auto: 37.5, manual: null });
    const { service, quotations } = setup();
    await service.send({ id: 42, canSendDirect: true }, 10);
    expect(quotations.update).toHaveBeenCalledWith(expect.anything(), 10, { singleRoomSupplement: 37.5 });
    const update = vi.mocked(quotations.update).mock.invocationCallOrder[0]!;
    expect(update).toBeLessThan(vi.mocked(quotations.send).mock.invocationCallOrder[0]!);
  });

  it('giữ nguyên số Sale đã nhập tay khi gửi', async () => {
    supplement({ auto: 37.5, manual: 20 });
    const { service, quotations } = setup();
    await service.send({ id: 42, canSendDirect: true }, 10);
    expect(quotations.update).not.toHaveBeenCalled();
    expect(quotations.send).toHaveBeenCalled();
  });

  it('chặn gửi khi Sale không có quyền gửi thẳng và báo giá chưa duyệt', async () => {
    supplement({ auto: 0, manual: null });
    const { service, quotations } = setup();
    await expect(service.send({ id: 42, canSendDirect: false }, 10)).rejects.toThrow(/Tổng quản duyệt/);
    expect(quotations.send).not.toHaveBeenCalled();
  });

  it('cho gửi bản đã duyệt dù không có quyền gửi thẳng', async () => {
    supplement({ auto: 0, manual: null });
    vi.mocked(approvalRepo.lock).mockResolvedValueOnce({ approvalStatus: 'APPROVED' } as never);
    const { service, quotations } = setup();
    await service.send({ id: 42, canSendDirect: false }, 10);
    expect(quotations.send).toHaveBeenCalled();
  });

  it('Sale có quyền gửi thẳng gửi bản đang chờ duyệt → tự rút yêu cầu duyệt rồi gửi', async () => {
    supplement({ auto: 0, manual: null });
    vi.mocked(approvalRepo.lock).mockResolvedValueOnce({ approvalStatus: 'PENDING' } as never);
    const { service, quotations } = setup();
    await service.send({ id: 42, canSendDirect: true }, 10);
    expect(approvalRepo.setStatus).toHaveBeenCalledWith(expect.anything(), 10, 'NONE');
    expect(approvalRepo.log).toHaveBeenCalledWith(
      expect.anything(),
      10,
      'WITHDRAW',
      42,
      'Gửi thẳng cho khách',
    );
    expect(quotations.send).toHaveBeenCalled();
  });

  it('không ghi gì khi không có phụ thu tự tính', async () => {
    supplement({ auto: 0, manual: null });
    const { service, quotations } = setup();
    await service.send({ id: 42, canSendDirect: true }, 10);
    expect(quotations.update).not.toHaveBeenCalled();
  });
  it('rejects creating a version under another seller identity', async () => {
    const { service, quotations } = setup();
    await expect(service.createVersion(7, 10, {})).rejects.toMatchObject({ statusCode: 403 });
    expect(quotations.insert).not.toHaveBeenCalled();
  });
  it('confirms a version and selects it as applied in the same transaction', async () => {
    const { service, quotations } = setup({ ...header, status: 'SENT' });
    await service.confirm(42, 10);
    expect(quotations.confirm).toHaveBeenCalledWith(expect.anything(), 10);
    expect(quotationHistoryRepository.select).toHaveBeenCalledWith(expect.anything(), 'BG-1', 1, 42);
  });
  it('only allows the creator to apply an active confirmed version', async () => {
    const draft = setup();
    await expect(draft.service.applyVersion(42, 10)).rejects.toMatchObject({ statusCode: 422 });
    const confirmed = setup({ ...header, status: 'CONFIRMED' });
    await expect(confirmed.service.applyVersion(7, 10)).rejects.toMatchObject({ statusCode: 403 });
    await confirmed.service.applyVersion(42, 10);
    expect(quotationHistoryRepository.select).toHaveBeenCalledWith(expect.anything(), 'BG-1', 1, 42);
  });

  describe('advanceStage (UC-D01)', () => {
    const confirmed = (over: object = {}) =>
      setup({ ...header, status: 'CONFIRMED', fulfilmentStage: 'CONFIRMED', ...over });

    it('moves to the next stage in order', async () => {
      const { service, quotations, tx } = confirmed();
      await service.advanceStage(42, 10, 'PREPARING');
      expect(quotations.setFulfilmentStage).toHaveBeenCalledWith(expect.anything(), 10, 'PREPARING', null, 42);
      expect(tx.actors).toEqual([42]);
    });

    it('rejects skipping a stage', async () => {
      const { service, quotations } = confirmed();
      await expect(service.advanceStage(42, 10, 'RUNNING')).rejects.toThrow(ConflictError);
      expect(quotations.setFulfilmentStage).not.toHaveBeenCalled();
    });

    it('requires a reason to mark as done', async () => {
      const { service, quotations } = confirmed({ fulfilmentStage: 'AWAITING_FEEDBACK' });
      await expect(service.advanceStage(42, 10, 'DONE')).rejects.toThrow(ConflictError);
      expect(quotations.setFulfilmentStage).not.toHaveBeenCalled();
      await service.advanceStage(42, 10, 'DONE', 'Đã nhập feedback');
      expect(quotations.setFulfilmentStage).toHaveBeenCalledWith(
        expect.anything(),
        10,
        'DONE',
        'Đã nhập feedback',
        42,
      );
    });

    it('requires a reason to reopen a done quotation', async () => {
      const { service, quotations } = confirmed({ fulfilmentStage: 'DONE' });
      await expect(service.advanceStage(42, 10, 'AWAITING_FEEDBACK')).rejects.toThrow(ConflictError);
      await service.advanceStage(42, 10, 'AWAITING_FEEDBACK', 'Khách báo thiếu feedback');
      expect(quotations.setFulfilmentStage).toHaveBeenCalledWith(
        expect.anything(),
        10,
        'AWAITING_FEEDBACK',
        'Khách báo thiếu feedback',
        42,
      );
    });

    it('refuses to change stage before the quotation is confirmed', async () => {
      const { service, quotations } = setup({ ...header, status: 'SENT', fulfilmentStage: null });
      await expect(service.advanceStage(42, 10, 'PREPARING')).rejects.toThrow(BusinessRuleError);
      expect(quotations.setFulfilmentStage).not.toHaveBeenCalled();
    });

    it('only allows the owner to change stage', async () => {
      const { service, quotations } = confirmed();
      await expect(service.advanceStage(7, 10, 'PREPARING')).rejects.toMatchObject({ statusCode: 403 });
      expect(quotations.setFulfilmentStage).not.toHaveBeenCalled();
    });
  });
});
