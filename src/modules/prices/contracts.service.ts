import type { Executor } from '../../db/database.js';
import type { TxRunner } from '../../db/transaction.js';
import { BusinessRuleError, ConflictError, NotFoundError } from '../../shared/errors/index.js';
import { toPage } from '../../shared/http/pagination.js';
import type { ContractsRepository } from './contracts.repository.js';
import type {
  ContractListQuery,
  CreateAddendumBody,
  CreateContractBody,
  UpdateAddendumBody,
  UpdateContractBody,
} from './contracts.schemas.js';

export interface ContractsServiceDeps {
  db: Executor;
  runInTx: TxRunner;
  repo: ContractsRepository;
}

const found = <T>(row: T | undefined, entity: string, id: number): T => {
  if (!row) throw new NotFoundError(entity, id);
  return row;
};

/** Khoảng ngày sau khi ghép giá trị mới vào bản ghi cũ (PATCH gửi thiếu một đầu). */
function merged(
  current: { validFrom: string; validTo: string },
  input: { validFrom?: string; validTo?: string },
) {
  const range = {
    validFrom: input.validFrom ?? current.validFrom,
    validTo: input.validTo ?? current.validTo,
  };
  if (range.validFrom > range.validTo) throw new BusinessRuleError('validFrom phải <= validTo');
  return range;
}

/**
 * Hợp đồng giá + phụ lục (BE-PRC-01…09). Giá nằm trong HĐ/phụ lục và không thu hẹp khi còn giá ngoài
 * do trigger DB kiểm (P0001 → 422); phụ lục ⊂ HĐ do service kiểm vì DB không có ràng buộc này.
 */
export function createContractsService(deps: ContractsServiceDeps) {
  const { db, runInTx, repo } = deps;

  async function requireAddendumInside(
    executor: Executor,
    contractId: number,
    range: { validFrom: string; validTo: string },
  ) {
    const c = found(await repo.findContract(executor, contractId), 'hợp đồng', contractId);
    if (range.validFrom < c.validFrom || range.validTo > c.validTo)
      throw new BusinessRuleError(
        `Hiệu lực phụ lục ${range.validFrom} – ${range.validTo} nằm ngoài hợp đồng ${c.validFrom} – ${c.validTo}`,
      );
  }

  return {
    async listContracts(query: ContractListQuery) {
      const { rows, total } = await repo.listContracts(db, query);
      return toPage(rows, total, query);
    },

    async getContract(id: number) {
      const c = found(await repo.findContractDetail(db, id), 'hợp đồng', id);
      const [addenda, priceCounts] = await Promise.all([
        repo.listAddenda(db, id),
        repo.countContractPrices(db, id),
      ]);
      const { supplierCode, supplierName, ...contract } = c;
      return {
        ...contract,
        daysToExpiry: Number(c.daysToExpiry),
        supplier: { id: c.supplierId, code: supplierCode, name: supplierName },
        addenda,
        priceCounts,
      };
    },

    createContract: (actorId: number, input: CreateContractBody) =>
      runInTx(actorId, (trx) => repo.insertContract(trx, { ...input, recordedBy: actorId })),

    /** BE-PRC-04: không thu hẹp khi còn phụ lục ngoài khoảng (giá ngoài khoảng do trigger chặn). */
    updateContract: (actorId: number, id: number, input: UpdateContractBody) =>
      runInTx(actorId, async (trx) => {
        const current = found(await repo.findContract(trx, id), 'hợp đồng', id);
        const range = merged(current, input);
        const outside = await repo.addendaOutside(trx, id, range.validFrom, range.validTo);
        if (outside.length > 0)
          throw new BusinessRuleError(
            `Không thu hẹp hiệu lực hợp đồng: phụ lục ${outside.map((a) => a.addendumNumber).join(', ')} nằm ngoài khoảng mới`,
          );
        return found(await repo.updateContract(trx, id, input), 'hợp đồng', id);
      }),

    /** BE-PRC-05: chỉ xoá HĐ nhập nhầm, chưa có phụ lục và chưa có giá (kể cả đã ẩn). */
    deleteContract: (actorId: number, id: number) =>
      runInTx(actorId, async (trx) => {
        found(await repo.findContract(trx, id), 'hợp đồng', id);
        const [addenda, prices] = await Promise.all([
          repo.listAddenda(trx, id),
          repo.countContractPrices(trx, id),
        ]);
        const servicePrices = prices.active + prices.inactive;
        if (addenda.length > 0 || servicePrices > 0)
          throw new ConflictError('Hợp đồng đã có phụ lục hoặc giá — không xoá được', {
            addenda: addenda.length,
            servicePrices,
          });
        await repo.deleteContract(trx, id);
      }),

    async listAddenda(contractId: number) {
      found(await repo.findContract(db, contractId), 'hợp đồng', contractId);
      return repo.listAddenda(db, contractId);
    },

    createAddendum: (actorId: number, contractId: number, input: CreateAddendumBody) =>
      runInTx(actorId, async (trx) => {
        await requireAddendumInside(trx, contractId, input);
        return repo.insertAddendum(trx, { ...input, priceContractId: contractId });
      }),

    updateAddendum: (actorId: number, id: number, input: UpdateAddendumBody) =>
      runInTx(actorId, async (trx) => {
        const current = found(await repo.findAddendum(trx, id), 'phụ lục', id);
        await requireAddendumInside(trx, current.priceContractId, merged(current, input));
        return found(await repo.updateAddendum(trx, id, input), 'phụ lục', id);
      }),

    deleteAddendum: (actorId: number, id: number) =>
      runInTx(actorId, async (trx) => {
        found(await repo.findAddendum(trx, id), 'phụ lục', id);
        const servicePrices = await repo.countAddendumPrices(trx, id);
        if (servicePrices > 0)
          throw new ConflictError('Phụ lục đã có giá — không xoá được', { servicePrices });
        await repo.deleteAddendum(trx, id);
      }),
  };
}

export type ContractsService = ReturnType<typeof createContractsService>;
