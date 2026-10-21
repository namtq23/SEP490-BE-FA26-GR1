import { describe, expect, it, vi } from 'vitest';
import { fakeDb, fakeTxRunner } from '../../../test/helpers/fakes.js';
import { BusinessRuleError, ConflictError, NotFoundError } from '../../shared/errors/index.js';
import type { PriceSheetsRepository } from './price-sheets.repository.js';
import { createPriceSheetsService, type PriceSheetsServiceDeps } from './price-sheets.service.js';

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
};

/** `trx` giả cho các nhánh service tự đọc `priceContract`/`supplier` trực tiếp qua Kysely (không qua repo). */
function setup(
  overrides: Partial<Record<keyof PriceSheetsRepository, unknown>> = {},
  trxStub?: unknown,
) {
  const repo = {
    listPriceSheets: vi.fn().mockResolvedValue({ rows: [], total: 0 }),
    findPriceSheetDetail: vi.fn().mockResolvedValue(undefined),
    findPriceSheet: vi.fn().mockResolvedValue(sheet),
    insertPriceSheet: vi.fn().mockResolvedValue(sheet),
    updatePriceSheet: vi.fn().mockResolvedValue(sheet),
    findActiveSheetFor: vi.fn().mockResolvedValue(undefined),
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
  const actors: number[] = [];
  const runInTx = (
    trxStub
      ? (userId: number, fn: (t: unknown) => unknown) => {
          actors.push(userId);
          return fn(trxStub);
        }
      : fakeTxRunner().runInTx
  ) as PriceSheetsServiceDeps['runInTx'];
  return { service: createPriceSheetsService({ db: fakeDb, runInTx, repo }), repo, actors };
}

const contractRow = (overrides: Record<string, unknown> = {}) => ({
  selectFrom: () => ({
    selectAll: () => ({
      where: () => ({
        executeTakeFirst: () => Promise.resolve({ id: 4, supplierId: 3, validTo: '2099-01-01', ...overrides }),
      }),
    }),
    select: () => ({
      where: () => ({
        executeTakeFirst: () => Promise.resolve({ id: 4, validTo: '2099-01-01', ...overrides }),
      }),
    }),
  }),
});

const fullCells = (offerPrice: number | null) => [{ offerPrice, commonPrice: null }, { offerPrice, commonPrice: null }];

describe('price-sheets.service', () => {
  describe('createPriceSheet', () => {
    it('blocks when the contract does not belong to the supplier', async () => {
      const { service } = setup({}, contractRow({ supplierId: 99 }));
      await expect(
        service.createPriceSheet(2, { supplierId: 3, contractId: 4, seasonId: 5 }),
      ).rejects.toThrow(/không thuộc nhà cung cấp/);
    });

    it('blocks when a sheet already exists for the contract and season', async () => {
      const { service, repo } = setup(
        { findActiveSheetFor: vi.fn().mockResolvedValue({ id: 9 }) },
        contractRow(),
      );
      await expect(
        service.createPriceSheet(2, { supplierId: 3, contractId: 4, seasonId: 5 }),
      ).rejects.toThrow(ConflictError);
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
  });

  describe('submit (canSubmitSheet)', () => {
    it('blocks when the contract has expired', async () => {
      const { service } = setup({}, contractRow({ validTo: '2000-01-01' }));
      await expect(service.submit(2, 1)).rejects.toThrow(/đã hết hạn/);
    });

    it('blocks when some cells are still missing a price', async () => {
      const { service, repo } = setup(
        {
          countServiceItems: vi.fn().mockResolvedValue(2),
          listSegments: vi.fn().mockResolvedValue([{ id: 1 }, { id: 2 }]),
          listCells: vi.fn().mockResolvedValue(fullCells(100).slice(0, 1)),
        },
        contractRow(),
      );
      await expect(service.submit(2, 1)).rejects.toThrow(/chưa có giá/);
      expect(repo.updatePriceSheet).not.toHaveBeenCalled();
    });

    it('blocks when the sheet has no service items at all', async () => {
      const { service } = setup(
        {
          countServiceItems: vi.fn().mockResolvedValue(0),
          listSegments: vi.fn().mockResolvedValue([]),
          listCells: vi.fn().mockResolvedValue([]),
        },
        contractRow(),
      );
      await expect(service.submit(2, 1)).rejects.toThrow(/Chưa có mục dịch vụ/);
    });

    it('submits a fully-priced DRAFT sheet as PENDING', async () => {
      const { service, repo } = setup(
        {
          countServiceItems: vi.fn().mockResolvedValue(1),
          listSegments: vi.fn().mockResolvedValue([{ id: 1 }]),
          listCells: vi.fn().mockResolvedValue([{ offerPrice: 100, commonPrice: null }]),
        },
        contractRow(),
      );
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
      const { service, repo } = setup(
        {
          findPriceSheet: vi.fn().mockResolvedValue({ ...sheet, status: 'RETURNED' }),
          countServiceItems: vi.fn().mockResolvedValue(1),
          listSegments: vi.fn().mockResolvedValue([{ id: 1 }]),
          listCells: vi.fn().mockResolvedValue([{ offerPrice: 100, commonPrice: null }]),
        },
        contractRow(),
      );
      await service.submit(2, 1);
      expect(repo.insertHistory).toHaveBeenCalledWith(
        expect.anything(),
        expect.objectContaining({ action: 'resubmitted' }),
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
      const { service, repo } = setup({ findPriceSheet: vi.fn().mockResolvedValue({ ...sheet, status: 'DRAFT' }) });
      await expect(service.createNewVersion(2, 1)).rejects.toThrow(BusinessRuleError);
      expect(repo.insertPriceSheet).not.toHaveBeenCalled();
    });

    it('copies cells from the source sheet and bumps the version', async () => {
      const approved = { ...sheet, status: 'APPROVED' as const, version: 2 };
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
});
