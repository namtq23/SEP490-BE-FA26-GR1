import { describe, expect, it, vi } from 'vitest';
import { fakeDb, fakeTxRunner } from '../../../test/helpers/fakes.js';
import { BusinessRuleError, ConflictError, NotFoundError } from '../../shared/errors/index.js';
import type { ApprovalsRepository } from './approvals.repository.js';
import type { PriceSheetsRepository } from './price-sheets.repository.js';
import { createPriceSheetsService, type PriceSheetsServiceDeps } from './price-sheets.service.js';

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
  previousVersionId: null,
  status: 'DRAFT' as const,
  createdBy: 2,
  documentUrl: null as string | null,
};

function setup(
  overrides: Partial<Record<keyof PriceSheetsRepository, unknown>> = {},
  approvalsOverrides: Partial<Record<keyof ApprovalsRepository, unknown>> = {},
) {
  const repo = {
    listPriceSheets: vi.fn().mockResolvedValue({ rows: [], total: 0 }),
    findPriceSheetDetail: vi.fn().mockResolvedValue(undefined),
    findPriceSheet: vi.fn().mockResolvedValue(sheet),
    findContractRange: vi
      .fn()
      .mockResolvedValue({ id: 4, supplierId: 3, validFrom: '2026-01-01', validTo: '2099-01-01' }),
    findSeasonRange: vi.fn().mockResolvedValue({ id: 5, startDate: '2026-01-01', endDate: '2026-12-31' }),
    findSupplierCategory: vi.fn().mockResolvedValue({ id: 3, serviceCategory: 'ACCOMMODATION' }),
    insertPriceSheet: vi.fn().mockResolvedValue(sheet),
    updatePriceSheet: vi.fn().mockResolvedValue(sheet),
    findActiveSheetForScope: vi.fn().mockResolvedValue(undefined),
    findAddendumOfContract: vi
      .fn()
      .mockResolvedValue({ id: 7, addendumNumber: 'PL-01', kind: 'OFFER', version: 1 }),
    findContractKindByCode: vi
      .fn()
      .mockResolvedValue({ code: 'OFFER', name: 'Phụ lục offer', isAddendum: true, disabled: false }),
    otherApprovedSheets: vi.fn().mockResolvedValue([]),
    countServiceItems: vi.fn().mockResolvedValue(2),
    listServiceItems: vi.fn().mockResolvedValue([]),
    listSegments: vi.fn().mockResolvedValue([{ id: 1 }, { id: 2 }]),
    listCells: vi.fn().mockResolvedValue([]),
    upsertCell: vi.fn().mockResolvedValue(undefined),
    copyCells: vi.fn().mockResolvedValue(undefined),
    insertHistory: vi.fn().mockResolvedValue(undefined),
    listHistory: vi.fn().mockResolvedValue([]),
    previousSheet: vi.fn().mockResolvedValue(undefined),
    listCopySources: vi.fn().mockResolvedValue([]),
    ...overrides,
  } as unknown as PriceSheetsRepository;
  const approvalsRepo = {
    deactivateServicePrices: vi.fn().mockResolvedValue(undefined),
    materializeServicePrice: vi.fn().mockResolvedValue(undefined),
    ...approvalsOverrides,
  } as unknown as ApprovalsRepository;
  const tx = fakeTxRunner();
  const runInTx = tx.runInTx as PriceSheetsServiceDeps['runInTx'];
  return {
    service: createPriceSheetsService({ db: fakeDb, runInTx, repo, approvalsRepo }),
    repo,
    approvalsRepo,
    actors: tx.actors,
  };
}

/** HĐ dùng cho các nhánh kiểm tra NCC / hạn hợp đồng. */
const contractRange = (overrides: Record<string, unknown> = {}) =>
  vi.fn().mockResolvedValue({
    id: 4,
    supplierId: 3,
    validFrom: '2026-01-01',
    validTo: '2099-01-01',
    ...overrides,
  });

const fullCells = (offerPrice: number | null) => [
  { serviceItemId: 10, marketSegmentId: 1, offerPrice, commonPrice: null },
  { serviceItemId: 10, marketSegmentId: 2, offerPrice, commonPrice: null },
];

describe('price-sheets.service', () => {
  describe('createPriceSheet', () => {
    it('blocks when the contract does not belong to the supplier', async () => {
      const { service } = setup({ findContractRange: contractRange({ supplierId: 99 }) });
      await expect(
        service.createPriceSheet(2, { supplierId: 3, contractId: 4, seasonId: 5 }),
      ).rejects.toThrow(/không thuộc nhà cung cấp/);
    });

    it('blocks when the contract has already expired', async () => {
      const { service, repo } = setup({ findContractRange: contractRange({ validTo: '2000-01-01' }) });
      await expect(
        service.createPriceSheet(2, { supplierId: 3, contractId: 4, seasonId: 5 }),
      ).rejects.toThrow(/đã hết hạn/);
      expect(repo.insertPriceSheet).not.toHaveBeenCalled();
    });

    it('blocks when a sheet already exists for the contract and season', async () => {
      const { service, repo } = setup({ findActiveSheetForScope: vi.fn().mockResolvedValue({ id: 9 }) });
      await expect(
        service.createPriceSheet(2, { supplierId: 3, contractId: 4, seasonId: 5 }),
      ).rejects.toThrow(ConflictError);
      expect(repo.insertPriceSheet).not.toHaveBeenCalled();
    });

    it('attaches the sheet to an offer addendum of the same contract', async () => {
      const { service, repo } = setup();
      await service.createPriceSheet(2, { supplierId: 3, contractId: 4, addendumId: 7, seasonId: 5 });
      expect(repo.insertPriceSheet).toHaveBeenCalledWith(
        expect.anything(),
        expect.objectContaining({ contractAddendumId: 7 }),
      );
    });

    it('404 when the addendum does not belong to the contract', async () => {
      const { service, repo } = setup({ findAddendumOfContract: vi.fn().mockResolvedValue(undefined) });
      await expect(
        service.createPriceSheet(2, { supplierId: 3, contractId: 4, addendumId: 7, seasonId: 5 }),
      ).rejects.toThrow(NotFoundError);
      expect(repo.insertPriceSheet).not.toHaveBeenCalled();
    });
  });

  describe('saveCells', () => {
    it('blocks editing a locked (PENDING) sheet', async () => {
      const { service, repo } = setup({
        findPriceSheet: vi.fn().mockResolvedValue({ ...sheet, status: 'PENDING' }),
      });
      await expect(
        service.saveCells(2, 1, { patches: [{ marketSegmentId: 1, serviceItemId: 10 }] as never }),
      ).rejects.toThrow(ConflictError);
      expect(repo.upsertCell).not.toHaveBeenCalled();
    });

    it('upserts every patch and writes one history row', async () => {
      const { service, repo } = setup();
      await service.saveCells(2, 1, {
        patches: [
          { marketSegmentId: 1, serviceItemId: 10, offerPrice: 100 },
          { marketSegmentId: 2, serviceItemId: 10, offerPrice: 200 },
        ] as never,
      });
      expect(repo.upsertCell).toHaveBeenCalledTimes(2);
      expect(repo.insertHistory).toHaveBeenCalledWith(
        expect.anything(),
        expect.objectContaining({ priceSheetId: 1, action: 'edited', cellCount: 2 }),
      );
    });

    it('rejects copying from a sheet of another supplier', async () => {
      const { service, repo } = setup({
        findPriceSheet: vi
          .fn()
          .mockResolvedValueOnce(sheet)
          .mockResolvedValueOnce({ ...sheet, id: 9, supplierId: 77 }),
      });
      await expect(
        service.saveCells(2, 1, {
          patches: [{ marketSegmentId: 1, serviceItemId: 10, offerPrice: 100 }] as never,
          meta: { action: 'copied', sourceSheetId: 9 } as never,
        }),
      ).rejects.toThrow(BusinessRuleError);
      expect(repo.upsertCell).not.toHaveBeenCalled();
    });

    it('accepts copying from another sheet of the same supplier', async () => {
      const { service, repo } = setup({
        findPriceSheet: vi
          .fn()
          .mockResolvedValueOnce(sheet)
          .mockResolvedValueOnce({ ...sheet, id: 9 }),
      });
      await service.saveCells(2, 1, {
        patches: [{ marketSegmentId: 1, serviceItemId: 10, offerPrice: 100 }] as never,
        meta: { action: 'copied', sourceSheetId: 9, sourceSeasonId: 6, percent: 5 } as never,
      });
      expect(repo.upsertCell).toHaveBeenCalledTimes(1);
      expect(repo.insertHistory).toHaveBeenCalledWith(
        expect.anything(),
        expect.objectContaining({ action: 'copied', sourceSeasonId: 6, percent: 5 }),
      );
    });
  });

  describe('updateSheet (file NCC gửi về)', () => {
    it('lưu documentUrl và chạm updatedAt', async () => {
      const { service, repo } = setup();
      await service.updateSheet(2, 1, { documentUrl: 'https://res.cloudinary.com/x/bang-gia.pdf' });
      expect(repo.updatePriceSheet).toHaveBeenCalledWith(
        expect.anything(),
        1,
        expect.objectContaining({
          documentUrl: 'https://res.cloudinary.com/x/bang-gia.pdf',
          updatedAt: expect.any(Date),
        }),
      );
    });

    it('cho bỏ file đã gắn (documentUrl = null)', async () => {
      const { service, repo } = setup();
      await service.updateSheet(2, 1, { documentUrl: null });
      expect(repo.updatePriceSheet).toHaveBeenCalledWith(
        expect.anything(),
        1,
        expect.objectContaining({ documentUrl: null }),
      );
    });

    it('chặn khi bảng giá đang khoá', async () => {
      const { service, repo } = setup({
        findPriceSheet: vi.fn().mockResolvedValue({ ...sheet, status: 'APPROVED' }),
      });
      await expect(service.updateSheet(2, 1, { documentUrl: null })).rejects.toThrow(ConflictError);
      expect(repo.updatePriceSheet).not.toHaveBeenCalled();
    });

    it('404 khi bảng giá không tồn tại', async () => {
      const { service } = setup({ findPriceSheet: vi.fn().mockResolvedValue(undefined) });
      await expect(service.updateSheet(2, 99, { documentUrl: null })).rejects.toThrow(NotFoundError);
    });
  });

  describe('submit (canSubmitSheet)', () => {
    it('blocks when the contract has expired', async () => {
      const { service } = setup({ findContractRange: contractRange({ validTo: '2000-01-01' }) });
      await expect(service.submit(2, 1)).rejects.toThrow(/đã hết hạn/);
    });

    it('blocks when the contract is still being negotiated', async () => {
      const { service, repo } = setup({ findContractRange: contractRange({ negotiating: true }) });
      await expect(service.submit(2, 1)).rejects.toThrow(/đang đàm phán/);
      expect(repo.updatePriceSheet).not.toHaveBeenCalled();
    });

    it('blocks when some cells are still missing a price', async () => {
      const { service, repo } = setup({
        listServiceItems: vi.fn().mockResolvedValue([{ id: 10 }]),
        listSegments: vi.fn().mockResolvedValue([{ id: 1 }, { id: 2 }]),
        listCells: vi.fn().mockResolvedValue(fullCells(100).slice(0, 1)),
      });
      await expect(service.submit(2, 1)).rejects.toThrow(/chưa có giá/);
      expect(repo.updatePriceSheet).not.toHaveBeenCalled();
    });

    it('blocks when the sheet has no service items at all', async () => {
      const { service } = setup({
        listSegments: vi.fn().mockResolvedValue([]),
        listCells: vi.fn().mockResolvedValue([]),
      });
      await expect(service.submit(2, 1)).rejects.toThrow(/Chưa có mục dịch vụ/);
    });

    it('submits a fully-priced DRAFT sheet as PENDING', async () => {
      const { service, repo } = setup({
        listServiceItems: vi.fn().mockResolvedValue([{ id: 11 }]),
        listSegments: vi.fn().mockResolvedValue([{ id: 1 }]),
        listCells: vi.fn().mockResolvedValue([{ serviceItemId: 11, offerPrice: 100, commonPrice: null }]),
      });
      await service.submit(2, 1);
      expect(repo.updatePriceSheet).toHaveBeenCalledWith(
        expect.anything(),
        1,
        expect.objectContaining({ status: 'PENDING', submittedBy: 2 }),
      );
      expect(repo.insertHistory).toHaveBeenCalledWith(
        expect.anything(),
        expect.objectContaining({ action: 'submitted' }),
      );
    });

    it('marks a RETURNED sheet as resubmitted', async () => {
      const { service, repo } = setup({
        findPriceSheet: vi.fn().mockResolvedValue({ ...sheet, status: 'RETURNED' }),
        listServiceItems: vi.fn().mockResolvedValue([{ id: 11 }]),
        listSegments: vi.fn().mockResolvedValue([{ id: 1 }]),
        listCells: vi.fn().mockResolvedValue([{ serviceItemId: 11, offerPrice: 100, commonPrice: null }]),
      });
      await service.submit(2, 1);
      expect(repo.insertHistory).toHaveBeenCalledWith(
        expect.anything(),
        expect.objectContaining({ action: 'resubmitted' }),
      );
    });

    it('submit_direct: approves right away, over the full contract x season range', async () => {
      const menuSheet = { ...sheet, serviceType: 'restaurant' as const, currencyCode: 'USD' };
      const cells = [
        { serviceItemId: 11, menuPackageId: 11, marketSegmentId: null, offerPrice: null, commonPrice: 10 },
      ];
      const { service, repo, approvalsRepo } = setup({
        findPriceSheet: vi.fn().mockResolvedValue(menuSheet),
        findSupplierCategory: vi.fn().mockResolvedValue({ id: 3, serviceCategory: 'DINING' }),
        listServiceItems: vi.fn().mockResolvedValue([{ id: 11 }]),
        listSegments: vi.fn().mockResolvedValue([{ id: 1 }, { id: 2 }]),
        listCells: vi.fn().mockResolvedValue(cells),
        updatePriceSheet: vi.fn().mockResolvedValue({ ...menuSheet, status: 'APPROVED' }),
      });

      const updated = await service.submit(2, 1, true);

      expect(updated.status).toBe('APPROVED');
      // Vẫn ghi dấu "đã gửi" trước khi duyệt để lịch sử đọc được cả hai bước.
      expect(repo.insertHistory).toHaveBeenCalledWith(
        expect.anything(),
        expect.objectContaining({ action: 'submitted' }),
      );
      expect(repo.updatePriceSheet).toHaveBeenLastCalledWith(
        expect.anything(),
        1,
        expect.objectContaining({
          status: 'APPROVED',
          approvedBy: 2,
          // Giao của HĐ 2026-01-01..2099-01-01 và mùa 2026-01-01..2026-12-31.
          effectiveFrom: '2026-01-01',
          effectiveTo: '2026-12-31',
        }),
      );
      expect(approvalsRepo.materializeServicePrice).toHaveBeenCalledWith(
        expect.anything(),
        expect.objectContaining({
          menuPackageId: 11,
          marketSegmentId: null,
          unitPrice: 10,
          pricingUnit: 'PERSON',
          currencyCode: 'USD',
          validFrom: '2026-01-01',
          validTo: '2026-12-31',
        }),
      );
      expect(repo.insertHistory).toHaveBeenLastCalledWith(
        expect.anything(),
        expect.objectContaining({ action: 'approved' }),
      );
    });

    it('without submit_direct the sheet waits in the approval queue (any service type)', async () => {
      for (const serviceType of ['hotel', 'restaurant'] as const) {
        const { service, approvalsRepo } = setup({
          findPriceSheet: vi.fn().mockResolvedValue({ ...sheet, serviceType }),
          listSegments: vi.fn().mockResolvedValue([{ id: 1 }]),
          listCells: vi
            .fn()
            .mockResolvedValue([
              {
                serviceItemId: 11,
                menuPackageId: 11,
                marketSegmentId: serviceType === 'hotel' ? 1 : null,
                offerPrice: 100,
                commonPrice: null,
              },
            ]),
          listServiceItems: vi.fn().mockResolvedValue([{ id: 11 }]),
          findSupplierCategory: vi
            .fn()
            .mockResolvedValue({
              id: 3,
              serviceCategory: serviceType === 'hotel' ? 'ACCOMMODATION' : 'DINING',
            }),
        });
        await service.submit(2, 1);
        expect(approvalsRepo.materializeServicePrice).not.toHaveBeenCalled();
      }
    });

    it('submit_direct approves a hotel sheet too', async () => {
      const { service, approvalsRepo } = setup({
        listServiceItems: vi.fn().mockResolvedValue([{ id: 11 }]),
        listSegments: vi.fn().mockResolvedValue([{ id: 1 }]),
        listCells: vi.fn().mockResolvedValue([{ serviceItemId: 11, offerPrice: 100, commonPrice: null, marketSegmentId: 1 }]),
      });
      await service.submit(2, 1, true);
      expect(approvalsRepo.materializeServicePrice).toHaveBeenCalled();
    });

    it('ignores discontinued items: their cells neither count nor block submitting', async () => {
      // Hạng phòng 12 đã ngừng bán: không có trong listServiceItems, ô cũ của nó vẫn còn trong bảng.
      const { service, repo } = setup({
        listServiceItems: vi.fn().mockResolvedValue([{ id: 11 }]),
        listSegments: vi.fn().mockResolvedValue([{ id: 1 }]),
        listCells: vi.fn().mockResolvedValue([
          { serviceItemId: 11, marketSegmentId: 1, offerPrice: 100, commonPrice: null },
          { serviceItemId: 12, marketSegmentId: 1, offerPrice: null, commonPrice: null },
        ]),
      });
      await service.submit(2, 1);
      expect(repo.updatePriceSheet).toHaveBeenCalledWith(
        expect.anything(),
        1,
        expect.objectContaining({ status: 'PENDING' }),
      );
    });

    it('restaurant: a priced cell of a discontinued menu does not fail validation', async () => {
      const menuSheet = { ...sheet, serviceType: 'restaurant' as const, currencyCode: 'USD' };
      const { service, repo } = setup({
        findPriceSheet: vi.fn().mockResolvedValue(menuSheet),
        listServiceItems: vi.fn().mockResolvedValue([{ id: 11 }]),
        listSegments: vi.fn().mockResolvedValue([{ id: 1 }]),
        listCells: vi.fn().mockResolvedValue([
          { serviceItemId: 11, menuPackageId: 11, marketSegmentId: null, offerPrice: null, commonPrice: 10 },
          { serviceItemId: 12, menuPackageId: 12, marketSegmentId: null, offerPrice: null, commonPrice: 9 },
        ]),
      });
      await service.submit(2, 1);
      expect(repo.updatePriceSheet).toHaveBeenCalledWith(
        expect.anything(),
        1,
        expect.objectContaining({ status: 'PENDING' }),
      );
    });

    it('blocks submitting a sheet that is not DRAFT/RETURNED', async () => {
      const { service, repo } = setup({
        findPriceSheet: vi.fn().mockResolvedValue({ ...sheet, status: 'PENDING' }),
      });
      await expect(service.submit(2, 1)).rejects.toThrow(ConflictError);
      expect(repo.updatePriceSheet).not.toHaveBeenCalled();
    });
  });

  describe('createNewVersion', () => {
    it('only allows a new version from an APPROVED sheet', async () => {
      const { service, repo } = setup({
        findPriceSheet: vi.fn().mockResolvedValue({ ...sheet, status: 'DRAFT' }),
      });
      await expect(service.createNewVersion(2, 1)).rejects.toThrow(BusinessRuleError);
      expect(repo.insertPriceSheet).not.toHaveBeenCalled();
    });

    it('copies cells from the source sheet and bumps the version', async () => {
      const approved = {
        ...sheet,
        status: 'APPROVED' as const,
        version: 2,
        documentUrl: 'https://res.cloudinary.com/x/bang-gia.pdf',
      };
      const { service, repo } = setup({
        findPriceSheet: vi.fn().mockResolvedValue(approved),
        insertPriceSheet: vi.fn().mockResolvedValue({ ...approved, id: 10, version: 3 }),
      });
      await service.createNewVersion(2, 1);
      expect(repo.insertPriceSheet).toHaveBeenCalledWith(
        expect.anything(),
        expect.objectContaining({ version: 3, previousVersionId: 1, status: 'DRAFT' }),
      );
      expect(repo.copyCells).toHaveBeenCalledWith(expect.anything(), 1, 10);
      expect(repo.insertPriceSheet).toHaveBeenCalledWith(
        expect.anything(),
        expect.objectContaining({ documentUrl: approved.documentUrl }),
      );
      expect(repo.insertHistory).toHaveBeenCalledWith(
        expect.anything(),
        expect.objectContaining({ priceSheetId: 10, action: 'new_version', note: 'Từ v2' }),
      );
    });
  });

  describe('getPriceSheet', () => {
    it('404s for an unknown sheet', async () => {
      const { service } = setup({ findPriceSheetDetail: vi.fn().mockResolvedValue(undefined) });
      await expect(service.getPriceSheet(99)).rejects.toThrow(NotFoundError);
    });
  });

  describe('listPriceSheets (tiến độ)', () => {
    /** Một hàng của danh sách; service chỉ cần serviceType/supplierId/filled để tính tiến độ. */
    const listRow = (serviceType: string) => ({
      ...sheet,
      serviceType,
      effectiveStatus: 'DRAFT',
      filled: 2,
      supplierName: 'NCC',
      supplierCode: 'X',
      supplierCountryId: null,
      contractCode: 'HD-01',
      contractStatus: 'ACTIVE',
      seasonName: 'Mùa',
    });

    it('nhân số mục dịch vụ với số phân khúc cho bảng giá có chiều thị trường', async () => {
      const { service } = setup({
        listPriceSheets: vi.fn().mockResolvedValue({ rows: [listRow('hotel')], total: 1 }),
      });
      const page = await service.listPriceSheets({ page: 1, pageSize: 20 } as never);
      // 2 hạng phòng × 2 phân khúc.
      expect(page.data[0]?.progress).toEqual({ filled: 2, total: 4 });
    });

    it('không nhân với số phân khúc cho bảng giá nhà hàng', async () => {
      const { service } = setup({
        listPriceSheets: vi.fn().mockResolvedValue({ rows: [listRow('restaurant')], total: 1 }),
      });
      const page = await service.listPriceSheets({ page: 1, pageSize: 20 } as never);
      // 2 suất ăn × 1 cột giá/pax — nhân với 2 phân khúc thì tiến độ không bao giờ đủ 100%.
      expect(page.data[0]?.progress).toEqual({ filled: 2, total: 2 });
    });
  });

  describe('Vietnam timezone date check (#25)', () => {
    it('rejects creating or submitting a price sheet for a contract expired yesterday at 01:00 VN time (18:00 UTC)', async () => {
      vi.useFakeTimers();
      vi.setSystemTime(new Date('2026-06-14T18:00:00Z')); // 2026-06-15 01:00 Asia/Ho_Chi_Minh
      try {
        const { service } = setup({
          findContractRange: contractRange({ validTo: '2026-06-14' }),
        });
        await expect(
          service.createPriceSheet(2, {
            supplierId: 3,
            contractId: 4,
            seasonId: 5,
          }),
        ).rejects.toThrow(/hết hạn/);
        await expect(service.submit(2, 1)).rejects.toThrow(/hết hạn/);
      } finally {
        vi.useRealTimers();
      }
    });
  });
});
