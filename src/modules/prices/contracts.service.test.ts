import { describe, expect, it, vi } from 'vitest';
import { fakeDb, fakeTxRunner } from '../../../test/helpers/fakes.js';
import { BusinessRuleError, NotFoundError } from '../../shared/errors/index.js';
import type { ContractsRepository } from './contracts.repository.js';
import { createContractsService } from './contracts.service.js';

const contract = {
  id: 1,
  supplierId: 3,
  recordedBy: 4,
  contractNumber: 'HĐ-1',
  validFrom: '2026-01-01',
  validTo: '2027-12-31',
  documentUrl: null,
};

function setup(overrides: Partial<Record<keyof ContractsRepository, unknown>> = {}) {
  const repo = {
    findContract: vi.fn().mockResolvedValue(contract),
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
  it('records the actor as recordedBy on contracts', async () => {
    const { service, repo } = setup();
    await service.createContract(4, {
      supplierId: 3,
      contractNumber: 'HĐ-1',
      validFrom: '2026-01-01',
      validTo: '2026-12-31',
    });
    expect(repo.insertContract).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ recordedBy: 4 }),
    );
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
      await service.createAddendum(4, 1, {
        addendumNumber: 'PL-1',
        validFrom: '2026-12-01',
        validTo: '2026-12-31',
      });
      expect(repo.insertAddendum).toHaveBeenCalledWith(
        expect.anything(),
        expect.objectContaining({ priceContractId: 1 }),
      );
    });

    it('422 when the addendum runs past the contract', async () => {
      const { service, repo } = setup();
      await expect(
        service.createAddendum(4, 1, {
          addendumNumber: 'PL-2',
          validFrom: '2026-12-01',
          validTo: '2028-01-31',
        }),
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
