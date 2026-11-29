import { describe, expect, it, vi } from 'vitest';
import { fakeDb, fakeTxRunner } from '../../../test/helpers/fakes.js';
import { BusinessRuleError, ForbiddenError, NotFoundError } from '../../shared/errors/index.js';
import type { QuotationItemsRepository } from './quotation-items.repository.js';
import type { QuotationVersioningRepository } from './quotation-versioning.repository.js';
import type { QuotationsRepository } from './quotations.repository.js';
import { createQuotationsService, generateQuotationNumber } from './quotations.service.js';
import type * as HistoryModule from './quotation-history.repository.js';
import { quotationHistoryRepository } from './quotation-history.repository.js';
import { singleSupplementState } from './quotation-single-supplement.js';
import { quotationApprovalRepository as approvalRepo } from './quotation-approval.repository.js';
import { quotationCollaboratorsRepository } from './quotation-collaborators.repository.js';
import { tripDocJobs } from '../ai/trips/trip-doc-jobs.js';
vi.mock('../ai/trips/trip-doc-jobs.js', () => ({
  tripDocJobs: { tour: vi.fn(async () => {}), quotation: vi.fn(async () => {}) },
}));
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
vi.mock('./quotation-collaborators.repository.js', () => ({
  quotationCollaboratorsRepository: { isCollaborator: vi.fn().mockResolvedValue(false) },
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

/** Mặc định người tạo phụ trách mã khách; test riêng thay bằng hàm từ chối. */
let assertCanQuoteFor = vi.fn();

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
    activeGroupInFamily: vi.fn().mockResolvedValue(undefined),
    attachGroup: vi.fn(),
    listOptionTotals: vi.fn().mockResolvedValue([]),
    listDailyTotals: vi.fn().mockResolvedValue([]),
  } as unknown as QuotationsRepository;
  const items = {
    listItems: vi.fn().mockResolvedValue([]),
    listOptionItems: vi.fn().mockResolvedValue([]),
    listPaxTiers: vi.fn().mockResolvedValue([]),
    listTerms: vi.fn().mockResolvedValue([]),
    resetServiceSaleQuantities: vi.fn(),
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
    rateFor: async () => 25400,
    assertCanQuoteFor,
  });
  return { service, quotations, items, versioning, tx };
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

  describe('supplierFocToCustomer', () => {
    it('bật/tắt thì tính lại giá; vừa tắt thì trả SL tính bán về bằng SL trước khi tính', async () => {
      const { repriceQuotation } = await import('./quotation-repricing.js');
      const on = setup({ ...header, supplierFocToCustomer: true });
      await on.service.update(42, 10, { supplierFocToCustomer: false });
      expect(on.items.resetServiceSaleQuantities).toHaveBeenCalledWith(expect.anything(), 10);
      expect(repriceQuotation).toHaveBeenCalledWith(expect.anything(), 10);
    });

    it('bật cờ hoặc gửi lại giá trị cũ thì không đặt lại SL tính bán', async () => {
      const off = setup({ ...header, supplierFocToCustomer: false });
      await off.service.update(42, 10, { supplierFocToCustomer: true });
      expect(off.items.resetServiceSaleQuantities).not.toHaveBeenCalled();
      const alreadyOff = setup({ ...header, supplierFocToCustomer: false });
      await alreadyOff.service.update(42, 10, { supplierFocToCustomer: false });
      expect(alreadyOff.items.resetServiceSaleQuantities).not.toHaveBeenCalled();
    });

    it('phiên bản mới chép cờ từ bản nguồn', async () => {
      const { service, quotations } = setup({ ...header, supplierFocToCustomer: true });
      await service.createVersion(42, 10, {});
      expect(quotations.insert).toHaveBeenCalledWith(
        expect.anything(),
        expect.objectContaining({ supplierFocToCustomer: true, versionNumber: 3 }),
      );
    });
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
      supplierFocToCustomer: false,
      validUntil: '2026-11-30',
    });
    expect(quotations.insert).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ createdBy: 42, quotationNumber: expect.stringMatching(/^BG-20261012-/) }),
    );
    expect(tx.actors).toEqual([42]);
  });

  it('rejects creating or duplicating for a partner owned by another sale', async () => {
    assertCanQuoteFor = vi.fn().mockRejectedValue(new ForbiddenError('Mã khách này do sale khác phụ trách.'));
    try {
      const { service, quotations } = setup({ ...header, createdBy: 42 });
      await expect(
        service.create(42, { partnerAgentId: 9 } as Parameters<typeof service.create>[1]),
      ).rejects.toBeInstanceOf(ForbiddenError);
      await expect(service.duplicate(42, 10)).rejects.toBeInstanceOf(ForbiddenError);
      expect(quotations.insert).not.toHaveBeenCalled();
      expect(assertCanQuoteFor).toHaveBeenCalledWith(expect.anything(), 9, 42);
    } finally {
      assertCanQuoteFor = vi.fn();
    }
  });

  it('locks the configured VND/USD rate of the creation day, ignoring the client value', async () => {
    const rateFor = vi.fn().mockResolvedValue(25400);
    const quotations = { insert: vi.fn().mockResolvedValue(11), findById: vi.fn().mockResolvedValue(header) };
    const tx = fakeTxRunner();
    const service = createQuotationsService({
      db: fakeDb,
      runInTx: tx.runInTx,
      quotations: quotations as never,
      items: { listItems: vi.fn().mockResolvedValue([]) } as never,
      versioning: {} as never,
      now: () => new Date('2026-10-12T20:00:00Z'),
      rateFor,
      assertCanQuoteFor: vi.fn(),
    });
    await service
      .create(42, {
        tourId: 1,
        partnerAgentId: 1,
        marketSegmentId: 1,
        startDate: '2026-12-10',
        endDate: '2026-12-12',
        payingGuestCount: 20,
        focGuestCount: 0,
        currencyCode: 'USD',
        exchangeRateBaseCurrency: 'VND',
        exchangeRate: 99999,
        isNoShopping: false,
        supplierFocToCustomer: false,
        validUntil: '2026-11-30',
      })
      .catch(() => undefined);
    // 20:00 UTC ngày 12 = 03:00 ngày 13 giờ VN.
    expect(rateFor).toHaveBeenCalledWith(expect.anything(), '2026-10-13');
    expect(quotations.insert).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ exchangeRate: 25400 }),
    );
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

  it('E1-06: chốt tổng phụ thu phòng đơn các dòng lưu trú vào báo giá trước khi gửi', async () => {
    supplement({ auto: 37.5, manual: null });
    const { service, quotations } = setup();
    await service.send({ id: 42, canSendDirect: true }, 10);
    expect(quotations.update).toHaveBeenCalledWith(expect.anything(), 10, { singleRoomSupplement: 37.5 });
    const update = vi.mocked(quotations.update).mock.invocationCallOrder[0]!;
    expect(update).toBeLessThan(vi.mocked(quotations.send).mock.invocationCallOrder[0]!);
  });

  it('E1-06: không có phụ thu thì xoá số cũ cấp báo giá (không còn nhập tay ở đây)', async () => {
    supplement({ auto: 0, manual: null });
    const { service, quotations } = setup();
    await service.send({ id: 42, canSendDirect: true }, 10);
    expect(quotations.update).toHaveBeenCalledWith(expect.anything(), 10, { singleRoomSupplement: null });
    expect(quotations.send).toHaveBeenCalled();
  });

  it('chặn gửi khi Sale không có quyền gửi thẳng và báo giá chưa duyệt', async () => {
    supplement({ auto: 0, manual: null });
    const { service, quotations } = setup();
    await expect(service.send({ id: 42, canSendDirect: false }, 10)).rejects.toThrow(
      /Trưởng BP Thị trường duyệt/,
    );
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
    // BE-AIR-05: chương trình đã chốt vào kho tìm kiếm, cùng transaction.
    expect(tripDocJobs.quotation).toHaveBeenCalledWith(expect.anything(), 10);
  });
  it('only allows the creator to apply an active confirmed version', async () => {
    const draft = setup();
    await expect(draft.service.applyVersion(42, 10)).rejects.toMatchObject({ statusCode: 422 });
    const confirmed = setup({ ...header, status: 'CONFIRMED' });
    await expect(confirmed.service.applyVersion(7, 10)).rejects.toMatchObject({ statusCode: 403 });
    await confirmed.service.applyVersion(42, 10);
    expect(quotationHistoryRepository.select).toHaveBeenCalledWith(expect.anything(), 'BG-1', 1, 42);
  });

  describe('phân quyền giữa các seller (issue #110)', () => {
    const asCollaborator = () =>
      vi.mocked(quotationCollaboratorsRepository.isCollaborator).mockResolvedValueOnce(true);

    it('seller khác không sửa/gửi/huỷ/lập dự toán được báo giá tạo trực tiếp', async () => {
      const { service, quotations } = setup();
      await expect(service.update(7, 10, { payingGuestCount: 25 })).rejects.toMatchObject({
        statusCode: 403,
      });
      await expect(service.send({ id: 7, canSendDirect: true }, 10)).rejects.toMatchObject({
        statusCode: 403,
      });
      await expect(service.cancel(7, 10, 'x')).rejects.toMatchObject({ statusCode: 403 });
      const confirmed = setup({ ...header, status: 'CONFIRMED' });
      await expect(confirmed.service.generateCostEstimate(7, 10, { versionNumber: 1 })).rejects.toMatchObject(
        { statusCode: 403 },
      );
      expect(quotations.update).not.toHaveBeenCalled();
      expect(quotations.send).not.toHaveBeenCalled();
    });

    it('người được cấp sửa được báo giá của người tạo', async () => {
      const { service, quotations } = setup();
      asCollaborator();
      await service.update(7, 10, { payingGuestCount: 25 });
      expect(quotations.update).toHaveBeenCalledWith(expect.anything(), 10, { payingGuestCount: 25 });
      expect(quotationCollaboratorsRepository.isCollaborator).toHaveBeenCalledWith(
        expect.anything(),
        'BG-1',
        7,
      );
    });

    it('người được cấp lập phiên bản mới nhưng người tạo của mã báo giá giữ nguyên', async () => {
      const { service, quotations } = setup({ ...header, status: 'SENT', sentAt: new Date() });
      asCollaborator();
      await service.createVersion(7, 10, {});
      expect(quotations.insert).toHaveBeenCalledWith(
        expect.anything(),
        expect.objectContaining({ createdBy: 42 }),
      );
    });

    it('người được cấp không xoá được nháp (chỉ người tạo)', async () => {
      const { service, quotations } = setup();
      vi.mocked(quotationCollaboratorsRepository.isCollaborator).mockResolvedValue(true);
      await expect(service.remove(7, 10)).rejects.toMatchObject({ statusCode: 403 });
      vi.mocked(quotationCollaboratorsRepository.isCollaborator).mockResolvedValue(false);
      expect(quotations.update).not.toHaveBeenCalled();
    });

    it('danh sách lọc theo người xem', async () => {
      const { service, quotations } = setup();
      await service.list(7, { page: 1, pageSize: 20 });
      expect(quotations.list).toHaveBeenCalledWith(
        expect.anything(),
        expect.objectContaining({ viewerId: 7 }),
      );
    });

    it('seller (ownOnly) chỉ lấy báo giá mình tạo hoặc được cấp, mọi trạng thái', async () => {
      const { service, quotations } = setup();
      await service.list(7, { page: 1, pageSize: 20 }, false, true);
      expect(quotations.list).toHaveBeenCalledWith(
        expect.anything(),
        expect.objectContaining({ viewerId: 7, ownOnly: true }),
      );
    });

    it('access=mine lấy báo giá tôi tạo hoặc được cấp', async () => {
      const { service, quotations } = setup();
      await service.list(7, { page: 1, pageSize: 20, access: 'mine' });
      expect(quotations.list).toHaveBeenCalledWith(
        expect.anything(),
        expect.objectContaining({ managedById: 7, viewerId: 7 }),
      );
    });
  });

  describe('createVersion khi đã có đoàn', () => {
    it('khoá báo giá khi đoàn đã chạy: không tạo phiên bản mới', async () => {
      const { service, quotations } = setup({ ...header, status: 'CONFIRMED' });
      vi.mocked(quotations.activeGroupInFamily).mockResolvedValueOnce({ id: 5, status: 'RUNNING' });
      await expect(service.createVersion(42, 10, {})).rejects.toThrow(BusinessRuleError);
      expect(quotations.activeGroupInFamily).toHaveBeenCalledWith(expect.anything(), 'BG-1');
      expect(quotations.insert).not.toHaveBeenCalled();
    });
    it('vẫn cho tạo phiên bản mới khi đoàn còn Chuẩn bị', async () => {
      const { service, quotations } = setup({ ...header, status: 'CONFIRMED' });
      vi.mocked(quotations.activeGroupInFamily).mockResolvedValueOnce({ id: 5, status: 'PREPARING' });
      await service.createVersion(42, 10, {});
      expect(quotations.insert).toHaveBeenCalled();
    });
  });

  it('chọn bản áp dụng kéo đoàn sang bản đó', async () => {
    const { service, quotations } = setup({ ...header, status: 'CONFIRMED' });
    await service.applyVersion(42, 10);
    expect(quotations.attachGroup).toHaveBeenCalledWith(expect.anything(), 10);
  });
});
