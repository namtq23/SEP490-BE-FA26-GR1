import { describe, expect, it, vi } from 'vitest';
import { fakeDb, fakeTxRunner } from '../../../test/helpers/fakes.js';
import { BusinessRuleError, ConflictError } from '../../shared/errors/index.js';
import type { ApprovalsRepository } from './approvals.repository.js';
import { createApprovalsService, type ApprovalsServiceDeps } from './approvals.service.js';
import type { PriceSheetsRepository } from './price-sheets.repository.js';
import { supplierDocJobs } from '../ai/sources/supplier-doc-jobs.js';

vi.mock('../ai/sources/supplier-doc-jobs.js', () => ({
  supplierDocJobs: {
    contract: vi.fn(async () => {}),
    addendum: vi.fn(async () => {}),
    priceSheet: vi.fn(async () => {}),
    servicePrices: vi.fn(async () => {}),
    beforeDeactivate: vi.fn(async () => {}),
    survey: vi.fn(async () => {}),
    feedback: vi.fn(async () => {}),
    visa: vi.fn(async () => {}),
    visaCountry: vi.fn(async () => {}),
  },
}));

const sheet = {
  id: 1,
  supplierId: 3,
  priceContractId: 4,
  seasonId: 5,
  serviceType: 'hotel' as const,
  currencyCode: 'VND',
  version: 1,
  status: 'PENDING' as const,
  createdBy: 2,
  submittedBy: 2,
};

const cell = {
  id: 1,
  priceSheetId: 1,
  marketSegmentId: 1,
  roomTypeId: 10,
  vehicleRouteId: null,
  vehicleTypeId: null,
  visaServiceId: null,
  menuPackageId: null,
  ticketTypeId: null,
  commonPrice: 100,
  offerPrice: null,
  singleSupplement: null,
  focPaidQuantity: null,
  focFreeQuantity: null,
  extraKmPrice: null,
  note: null,
};

/** Khoảng hiệu lực HĐ ∩ mùa mà approve() kiểm tra (đọc qua priceSheetsRepo). */
const ranges = (contract = {}, season = {}) => ({
  findContractRange: vi
    .fn()
    .mockResolvedValue({ id: 4, supplierId: 3, validFrom: '2026-01-01', validTo: '2026-12-31', ...contract }),
  findSeasonRange: vi
    .fn()
    .mockResolvedValue({ id: 5, startDate: '2026-01-01', endDate: '2026-12-31', ...season }),
});

function setup(
  priceSheetsOverrides: Partial<Record<keyof PriceSheetsRepository, unknown>> = {},
  repoOverrides: Partial<Record<keyof ApprovalsRepository, unknown>> = {},
) {
  const priceSheetsRepo = {
    findPriceSheet: vi.fn().mockResolvedValue(sheet),
    ...ranges(),
    updatePriceSheet: vi.fn().mockResolvedValue({ ...sheet, status: 'APPROVED' }),
    otherApprovedSheets: vi.fn().mockResolvedValue([]),
    insertHistory: vi.fn().mockResolvedValue(undefined),
    listCells: vi.fn().mockResolvedValue([cell]),
    listSegments: vi.fn().mockResolvedValue([{ id: 1 }]),
    countServiceItems: vi.fn().mockResolvedValue(1),
    previousSheet: vi.fn().mockResolvedValue(undefined),
    ...priceSheetsOverrides,
  } as unknown as PriceSheetsRepository;

  const repo = {
    listPending: vi.fn().mockResolvedValue([]),
    findUser: vi.fn().mockResolvedValue({ id: 2, firstName: 'An', middleName: null, lastName: 'Nguyễn' }),
    deactivateServicePrices: vi.fn().mockResolvedValue(undefined),
    materializeServicePrice: vi.fn().mockResolvedValue(undefined),
    ...repoOverrides,
  } as unknown as ApprovalsRepository;

  const tx = fakeTxRunner();
  return {
    service: createApprovalsService({
      db: fakeDb,
      runInTx: tx.runInTx as ApprovalsServiceDeps['runInTx'],
      repo,
      priceSheetsRepo,
    }),
    repo,
    priceSheetsRepo,
    actors: tx.actors,
  };
}

describe('approvals.service', () => {
  describe('approve', () => {
    it('blocks approving a sheet that is not PENDING', async () => {
      const { service, repo } = setup({
        findPriceSheet: vi.fn().mockResolvedValue({ ...sheet, status: 'DRAFT' }),
      });
      await expect(
        service.approve(9, 1, { effectiveFrom: '2026-02-01', effectiveTo: '2026-02-28' }),
      ).rejects.toThrow(ConflictError);
      expect(repo.materializeServicePrice).not.toHaveBeenCalled();
    });

    it('rejects an effective range outside the contract ∩ season intersection', async () => {
      const { service, repo } = setup(
        ranges(
          { validFrom: '2026-06-01', validTo: '2026-12-31' },
          { startDate: '2026-01-01', endDate: '2026-12-31' },
        ),
      );
      await expect(
        service.approve(9, 1, { effectiveFrom: '2026-01-01', effectiveTo: '2026-02-28' }),
      ).rejects.toThrow(BusinessRuleError);
      expect(repo.materializeServicePrice).not.toHaveBeenCalled();
    });

    it('rejects when the contract and the season do not overlap at all', async () => {
      const { service, repo } = setup(
        ranges(
          { validFrom: '2027-01-01', validTo: '2027-12-31' },
          { startDate: '2026-01-01', endDate: '2026-12-31' },
        ),
      );
      await expect(
        service.approve(9, 1, { effectiveFrom: '2026-02-01', effectiveTo: '2026-02-28' }),
      ).rejects.toThrow(/không có khoảng hiệu lực giao nhau/);
      expect(repo.materializeServicePrice).not.toHaveBeenCalled();
    });

    it('rejects effectiveTo before effectiveFrom', async () => {
      const { service } = setup();
      await expect(
        service.approve(9, 1, { effectiveFrom: '2026-03-01', effectiveTo: '2026-02-01' }),
      ).rejects.toThrow(BusinessRuleError);
    });

    it('expires prior APPROVED sheets for the same contract+season and materializes cells', async () => {
      const { service, repo, priceSheetsRepo } = setup({
        otherApprovedSheets: vi.fn().mockResolvedValue([{ id: 7 }]),
      });
      await service.approve(9, 1, { effectiveFrom: '2026-02-01', effectiveTo: '2026-02-28' });

      expect(priceSheetsRepo.updatePriceSheet).toHaveBeenCalledWith(
        expect.anything(),
        7,
        expect.objectContaining({ status: 'EXPIRED' }),
      );
      expect(priceSheetsRepo.insertHistory).toHaveBeenCalledWith(
        expect.anything(),
        expect.objectContaining({ priceSheetId: 7, action: 'expired' }),
      );
      expect(repo.deactivateServicePrices).toHaveBeenCalledWith(expect.anything(), 4, 5);
      // BE-AQA-01: bảng cũ (hết hạn) + bảng vừa duyệt nhúng lại; giá cũ sắp ẩn → xoá đoạn điều kiện.
      expect(supplierDocJobs.priceSheet).toHaveBeenCalledWith(expect.anything(), 7);
      expect(supplierDocJobs.priceSheet).toHaveBeenCalledWith(expect.anything(), 1);
      expect(supplierDocJobs.beforeDeactivate).toHaveBeenCalledWith(expect.anything(), 4, 5);
      expect(repo.materializeServicePrice).toHaveBeenCalledWith(
        expect.anything(),
        expect.objectContaining({ priceContractId: 4, seasonId: 5, roomTypeId: 10, unitPrice: 100 }),
      );
      expect(priceSheetsRepo.updatePriceSheet).toHaveBeenCalledWith(
        expect.anything(),
        1,
        expect.objectContaining({
          status: 'APPROVED',
          approvedBy: 9,
          returnReason: null,
          returnNote: null,
        }),
      );
      expect(priceSheetsRepo.insertHistory).toHaveBeenCalledWith(
        expect.anything(),
        expect.objectContaining({ priceSheetId: 1, action: 'approved' }),
      );
    });

    it('skips cells with no net price when materializing', async () => {
      const { repo, service } = setup({
        listCells: vi.fn().mockResolvedValue([{ ...cell, commonPrice: null, offerPrice: null }]),
      });
      await service.approve(9, 1, { effectiveFrom: '2026-02-01', effectiveTo: '2026-02-28' });
      expect(repo.materializeServicePrice).not.toHaveBeenCalled();
    });
  });

  describe('returnSheet', () => {
    it('blocks returning a sheet that is not PENDING', async () => {
      const { service, priceSheetsRepo } = setup({
        findPriceSheet: vi.fn().mockResolvedValue({ ...sheet, status: 'DRAFT' }),
      });
      await expect(
        service.returnSheet(9, 1, { reason: 'wrong_price', note: 'Sai giá phòng', flaggedCellIds: [] }),
      ).rejects.toThrow(ConflictError);
      expect(priceSheetsRepo.updatePriceSheet).not.toHaveBeenCalled();
    });

    it('returns a PENDING sheet with the reason/note and flagged-cell count', async () => {
      const { service, priceSheetsRepo } = setup();
      await service.returnSheet(9, 1, {
        reason: 'wrong_price',
        note: 'Sai giá phòng',
        flaggedCellIds: [11, 12],
      });
      expect(priceSheetsRepo.updatePriceSheet).toHaveBeenCalledWith(
        expect.anything(),
        1,
        expect.objectContaining({ status: 'RETURNED', returnReason: 'wrong_price', returnBy: 9 }),
      );
      expect(priceSheetsRepo.insertHistory).toHaveBeenCalledWith(
        expect.anything(),
        expect.objectContaining({ action: 'returned', cellCount: 2 }),
      );
    });
  });

  describe('queue', () => {
    it('computes conflictCount by comparing against the previous season sheet', async () => {
      const row = {
        id: 1,
        supplierId: 3,
        seasonId: 5,
        priceContractId: 4,
        serviceType: 'hotel' as const,
        supplierCode: 'NCC-1',
        supplierName: 'KS A',
        contractCode: 'HĐ-1',
        contractStatus: 'ACTIVE' as const,
        seasonName: 'Hè 2026',
        seasonStartDate: '2026-06-01',
        filled: 1,
        effectiveStatus: 'PENDING' as const,
        status: 'PENDING' as const,
        submittedBy: 2,
        createdBy: 2,
      };
      const previous = { id: 2 };
      const { service } = setup(
        {
          previousSheet: vi.fn().mockResolvedValue(previous),
          listCells: vi
            .fn()
            .mockImplementation((_db, id: number) =>
              Promise.resolve(
                id === 1
                  ? [{ serviceItemId: 10, marketSegmentId: 1, offerPrice: 150, commonPrice: null }]
                  : [{ serviceItemId: 10, marketSegmentId: 1, offerPrice: 100, commonPrice: null }],
              ),
            ),
        },
        {
          listPending: vi.fn().mockResolvedValue([row]),
        },
      );
      const [result] = await service.queue({ serviceTypes: undefined });
      expect(result!.conflictCount).toBe(1);
      expect(result!.sheet).not.toHaveProperty('seasonStartDate');
      expect(result!.submitterName).toBe('Nguyễn An');
    });

    /** Hàng tối thiểu của hàng đợi; chỉ serviceType/filled ảnh hưởng tới tiến độ. */
    const pendingRow = (serviceType: string) => ({
      id: 1,
      supplierId: 3,
      seasonId: 5,
      priceContractId: 4,
      serviceType,
      supplierCode: 'NCC-1',
      supplierName: 'NCC',
      contractCode: 'HĐ-1',
      contractStatus: 'ACTIVE' as const,
      seasonName: 'Mùa',
      seasonStartDate: '2026-11-01',
      filled: 2,
      effectiveStatus: 'PENDING' as const,
      status: 'PENDING' as const,
      submittedBy: 2,
      createdBy: 2,
    });

    it('nhân số mục dịch vụ với số phân khúc cho bảng giá có chiều thị trường', async () => {
      const { service } = setup(
        {
          countServiceItems: vi.fn().mockResolvedValue(2),
          listSegments: vi.fn().mockResolvedValue([{ id: 1 }, { id: 2 }]),
        },
        { listPending: vi.fn().mockResolvedValue([pendingRow('hotel')]) },
      );
      const [result] = await service.queue({ serviceTypes: undefined });
      expect(result!.progress).toEqual({ filled: 2, total: 4 });
    });

    it('không nhân với số phân khúc cho bảng giá nhà hàng', async () => {
      const { service } = setup(
        {
          countServiceItems: vi.fn().mockResolvedValue(2),
          listSegments: vi.fn().mockResolvedValue([{ id: 1 }, { id: 2 }]),
        },
        { listPending: vi.fn().mockResolvedValue([pendingRow('restaurant')]) },
      );
      const [result] = await service.queue({ serviceTypes: undefined });
      // 2 suất ăn × 1 cột giá/pax — người duyệt thấy 2/2, không phải 2/4.
      expect(result!.progress).toEqual({ filled: 2, total: 2 });
    });
  });
});
