import { describe, expect, it, vi } from 'vitest';
import { fakeDb, fakeTxRunner } from '../../../test/helpers/fakes.js';
import { BusinessRuleError, NotFoundError } from '../../shared/errors/index.js';
import type { ContractsRepository } from './contracts.repository.js';
import { createContractsService } from './contracts.service.js';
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

const contract = {
  id: 1,
  supplierId: 3,
  recordedBy: 4,
  contractNumber: 'HGD-2026-01',
  validFrom: '2026-01-01',
  validTo: '2027-12-31',
  documentUrl: null,
};

/** Body sau zod: `documentUrl` luôn có mặt (nullish + transform → `string | null`). */
const createBody = (overrides: Record<string, unknown> = {}) => ({
  supplierId: 3,
  contractNumber: 'HGD-2026-01',
  validFrom: '2026-01-01',
  validTo: '2026-12-31',
  documentUrl: null,
  kind: 'ANNUAL' as const,
  negotiating: false,
  note: null,
  ...overrides,
});

const addendumBody = (overrides: Record<string, unknown> = {}) => ({
  addendumNumber: 'PL-1',
  kind: 'PROMOTION',
  note: null,
  validFrom: '2026-12-01',
  validTo: '2026-12-31',
  documentUrl: null,
  ...overrides,
});

function setup(overrides: Partial<Record<keyof ContractsRepository, unknown>> = {}) {
  const repo = {
    findContract: vi.fn().mockResolvedValue(contract),
    findSupplierCode: vi.fn().mockResolvedValue({ code: 'HGD' }),
    contractNumbersWithPrefix: vi.fn().mockResolvedValue([]),
    findIdByContractNumber: vi.fn().mockResolvedValue(undefined),
    insertContract: vi.fn().mockResolvedValue(contract),
    updateContract: vi.fn().mockResolvedValue(contract),
    addendaOutside: vi.fn().mockResolvedValue([]),
    listAddenda: vi.fn().mockResolvedValue([]),
    countContractPrices: vi.fn().mockResolvedValue({ active: 0, inactive: 0 }),
    deleteContract: vi.fn(),
    findAddendum: vi.fn().mockResolvedValue({
      id: 9,
      priceContractId: 1,
      addendumNumber: 'PL-1',
      validFrom: '2026-12-01',
      validTo: '2026-12-31',
    }),
    // Loại HĐ/phụ lục đọc từ danh mục contract_kind; mặc định trả loại hợp lệ theo mã được hỏi.
    findContractKind: vi.fn(async (_db: unknown, code: string) => ({
      code,
      name: code,
      isAddendum: code === 'PROMOTION' || code === 'OFFER',
      disabled: false,
    })),
    maxAddendumVersion: vi.fn().mockResolvedValue(0),
    latestAddendum: vi.fn().mockResolvedValue(undefined),
    insertAddendum: vi.fn().mockResolvedValue({ id: 9 }),
    updateAddendum: vi.fn().mockResolvedValue({ id: 9 }),
    countAddendumPrices: vi.fn().mockResolvedValue(0),
    deleteAddendum: vi.fn(),
    ...overrides,
  } as unknown as ContractsRepository;
  const tx = fakeTxRunner();
  return { service: createContractsService({ db: fakeDb, runInTx: tx.runInTx, repo }), repo, tx };
}

describe('contracts.service', () => {
  it('422 when the contract kind is not in the catalog', async () => {
    const { service, repo } = setup({ findContractKind: vi.fn().mockResolvedValue(undefined) });
    await expect(service.createContract(4, createBody({ kind: 'NOPE' }))).rejects.toThrow(
      /không có trong danh mục/,
    );
    expect(repo.insertContract).not.toHaveBeenCalled();
  });

  it('422 when the contract kind is disabled', async () => {
    const { service, repo } = setup({
      findContractKind: vi
        .fn()
        .mockResolvedValue({ code: 'ANNUAL', name: 'Hợp đồng năm', isAddendum: false, disabled: true }),
    });
    await expect(service.createContract(4, createBody())).rejects.toThrow(/đã bị khoá/);
    expect(repo.insertContract).not.toHaveBeenCalled();
  });

  it('records the actor as recordedBy on contracts', async () => {
    const { service, repo } = setup();
    await service.createContract(4, createBody());
    expect(repo.insertContract).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ recordedBy: 4 }),
    );
    // BE-AQA-01: HĐ mới → việc nhúng tài liệu trong cùng transaction.
    expect(supplierDocJobs.contract).toHaveBeenCalledWith(expect.anything(), expect.any(Number));
  });

  describe('số HĐ <mã NCC>-<năm>-<NN>', () => {
    it('gợi ý số đầu tiên khi NCC chưa có HĐ nào trong năm', async () => {
      const { service } = setup();
      await expect(service.nextContractNumber({ supplierId: 3, year: 2026 })).resolves.toEqual({
        contractNumber: 'HGD-2026-01',
      });
    });

    it('gợi ý tiếp số lớn nhất đã dùng, bỏ qua số không đúng quy ước', async () => {
      const { service } = setup({
        contractNumbersWithPrefix: vi
          .fn()
          .mockResolvedValue(['HGD-2026-01', 'HGD-2026-07', 'HGD-2026-PL']),
      });
      await expect(service.nextContractNumber({ supplierId: 3, year: 2026 })).resolves.toEqual({
        contractNumber: 'HGD-2026-08',
      });
    });

    it('404 khi NCC không tồn tại', async () => {
      const { service } = setup({ findSupplierCode: vi.fn().mockResolvedValue(undefined) });
      await expect(service.nextContractNumber({ supplierId: 99, year: 2026 })).rejects.toThrow(
        NotFoundError,
      );
    });

    it('409 kèm path contractNumber khi số HĐ đã tồn tại trong cùng NCC', async () => {
      const { service, repo } = setup({
        findIdByContractNumber: vi.fn().mockResolvedValue({ id: 8 }),
      });
      await expect(service.createContract(4, createBody())).rejects.toMatchObject({
        statusCode: 409,
        details: [expect.objectContaining({ path: 'contractNumber' })],
      });
      expect(repo.insertContract).not.toHaveBeenCalled();
    });

    it('bỏ qua chính HĐ đang sửa khi kiểm tra trùng', async () => {
      const { service, repo } = setup();
      await service.updateContract(4, 1, { contractNumber: 'HGD-2026-02' });
      expect(repo.findIdByContractNumber).toHaveBeenCalledWith(
        expect.anything(),
        3,
        'HGD-2026-02',
        1,
      );
    });
  });

  describe('updateContract (BE-PRC-04)', () => {
    it('blocks narrowing when an addendum would fall outside', async () => {
      const { service, repo } = setup({
        addendaOutside: vi.fn().mockResolvedValue([{ addendumNumber: 'PL-1' }]),
      });
      await expect(service.updateContract(4, 1, { validTo: '2026-12-15' })).rejects.toThrow(/phụ lục PL-1/);
      expect(repo.addendaOutside).toHaveBeenCalledWith(expect.anything(), 1, '2026-01-01', '2026-12-15');
      expect(repo.updateContract).not.toHaveBeenCalled();
    });

    it('merges the old dates before checking validFrom <= validTo', async () => {
      const { service } = setup();
      await expect(service.updateContract(4, 1, { validFrom: '2028-01-01' })).rejects.toThrow(
        BusinessRuleError,
      );
    });

    it('only changing documentUrl passes', async () => {
      const { service, repo } = setup();
      await service.updateContract(4, 1, { documentUrl: 'https://x.vn/hd.pdf' });
      expect(repo.updateContract).toHaveBeenCalled();
    });
  });

  describe('deleteContract (BE-PRC-05)', () => {
    it('deletes an empty contract', async () => {
      const { service, repo, tx } = setup();
      await service.deleteContract(4, 1);
      expect(repo.deleteContract).toHaveBeenCalledWith(expect.anything(), 1);
      expect(tx.actors).toEqual([4]);
    });

    it('409 with counts when a hidden price exists', async () => {
      const { service, repo } = setup({
        countContractPrices: vi.fn().mockResolvedValue({ active: 0, inactive: 1 }),
      });
      await expect(service.deleteContract(4, 1)).rejects.toMatchObject({
        statusCode: 409,
        details: { addenda: 0, servicePrices: 1 },
      });
      expect(repo.deleteContract).not.toHaveBeenCalled();
    });
  });

  describe('addenda (BE-PRC-06…09)', () => {
    it('404 when listing addenda of an unknown contract', async () => {
      const { service } = setup({ findContract: vi.fn().mockResolvedValue(undefined) });
      await expect(service.listAddenda(99)).rejects.toThrow(NotFoundError);
    });

    it('creates an addendum inside the contract', async () => {
      const { service, repo } = setup();
      await service.createAddendum(4, 1, addendumBody());
      expect(repo.insertAddendum).toHaveBeenCalledWith(
        expect.anything(),
        expect.objectContaining({ priceContractId: 1 }),
      );
    });

    it('versions offer addenda of one contract and supersedes the previous one', async () => {
      const { service, repo } = setup({
        maxAddendumVersion: vi.fn().mockResolvedValue(2),
        latestAddendum: vi.fn().mockResolvedValue({ id: 7, version: 2 }),
      });
      await service.createAddendum(4, 1, addendumBody({ kind: 'OFFER' }));
      expect(repo.insertAddendum).toHaveBeenCalledWith(
        expect.anything(),
        expect.objectContaining({ kind: 'OFFER', version: 3 }),
      );
      expect(repo.updateAddendum).toHaveBeenCalledWith(expect.anything(), 7, { supersededBy: 9 });
    });

    it('422 when the addendum uses a standalone contract kind', async () => {
      const { service, repo } = setup();
      await expect(service.createAddendum(4, 1, addendumBody({ kind: 'ANNUAL' }))).rejects.toThrow(
        /chỉ dùng cho phụ lục|không dùng cho phụ lục/,
      );
      expect(repo.insertAddendum).not.toHaveBeenCalled();
    });

    it('422 when the addendum runs past the contract', async () => {
      const { service, repo } = setup();
      await expect(
        service.createAddendum(4, 1, addendumBody({ addendumNumber: 'PL-2', validTo: '2028-01-31' })),
      ).rejects.toThrow(/nằm ngoài hợp đồng/);
      expect(repo.insertAddendum).not.toHaveBeenCalled();
    });

    it('422 when an update moves the addendum outside the contract', async () => {
      const { service } = setup();
      await expect(service.updateAddendum(4, 9, { validFrom: '2025-12-01' })).rejects.toThrow(
        BusinessRuleError,
      );
    });

    it('409 when deleting an addendum with prices', async () => {
      const { service, repo } = setup({ countAddendumPrices: vi.fn().mockResolvedValue(2) });
      await expect(service.deleteAddendum(4, 9)).rejects.toMatchObject({
        statusCode: 409,
        details: { servicePrices: 2 },
      });
      expect(repo.deleteAddendum).not.toHaveBeenCalled();
    });
  });
});
