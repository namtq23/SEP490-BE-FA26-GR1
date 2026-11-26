import type { Executor } from '../../db/database.js';
import type { TxRunner } from '../../db/transaction.js';
import { BusinessRuleError, ConflictError, NotFoundError } from '../../shared/errors/index.js';
import { toPage } from '../../shared/http/pagination.js';
import { supplierDocJobs } from '../ai/sources/supplier-doc-jobs.js';
import type { ContractsRepository } from './contracts.repository.js';
import type {
  ContractListQuery,
  ContractNumberAvailabilityQuery,
  CreateAddendumBody,
  CreateContractBody,
  NextContractNumberQuery,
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

  /** Tiền tố `<mã NCC>-<năm>-` của quy ước số HĐ. */
  async function numberPrefix(executor: Executor, supplierId: number, year: number) {
    const supplier = found(await repo.findSupplierCode(executor, supplierId), 'nhà cung cấp', supplierId);
    return `${supplier.code.toUpperCase()}-${year}-`;
  }

  /** Số HĐ trùng → 409 kèm `details` path `contractNumber` để FE báo ngay dưới ô Số HĐ. */
  async function assertNumberFree(
    executor: Executor,
    supplierId: number,
    contractNumber: string | undefined,
    exceptId?: number,
  ) {
    if (contractNumber === undefined) return;
    if (!(await repo.findIdByContractNumber(executor, supplierId, contractNumber, exceptId))) return;
    throw new ConflictError(`Số HĐ ${contractNumber} đã tồn tại cho nhà cung cấp này`, [
      { location: 'body', path: 'contractNumber', message: `Số HĐ ${contractNumber} đã tồn tại` },
    ]);
  }

  /**
   * Loại HĐ/phụ lục lấy từ danh mục `contract_kind` (Cấu hình › Loại hợp đồng) nên phải kiểm ở service:
   * mã có thật, chưa bị khoá và đúng kiểu — `isAddendum` chỉ dùng cho phụ lục, còn lại là HĐ độc lập.
   */
  async function requireKind(executor: Executor, code: string | undefined, forAddendum: boolean) {
    if (code === undefined) return;
    const kind = await repo.findContractKind(executor, code);
    if (!kind) throw new BusinessRuleError(`Loại hợp đồng ${code} không có trong danh mục`);
    if (kind.disabled) throw new BusinessRuleError(`Loại hợp đồng ${kind.name} đã bị khoá`);
    if (kind.isAddendum !== forAddendum)
      throw new BusinessRuleError(
        forAddendum
          ? `${kind.name} là loại hợp đồng độc lập, không dùng cho phụ lục`
          : `${kind.name} chỉ dùng cho phụ lục, không tạo được hợp đồng riêng`,
      );
  }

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

    /** Số HĐ kế tiếp `<mã NCC>-<năm>-<NN>`: lấy số thứ tự lớn nhất đã dùng trong năm rồi +1. */
    async nextContractNumber({ supplierId, year }: NextContractNumberQuery) {
      const prefix = await numberPrefix(db, supplierId, year ?? new Date().getFullYear());
      const used = await repo.contractNumbersWithPrefix(db, supplierId, prefix);
      const max = used.reduce((acc, number) => {
        const seq = Number(number.slice(prefix.length));
        return Number.isInteger(seq) ? Math.max(acc, seq) : acc;
      }, 0);
      return { contractNumber: `${prefix}${String(max + 1).padStart(2, '0')}` };
    },

    async contractNumberAvailability({
      supplierId,
      contractNumber,
      excludeId,
    }: ContractNumberAvailabilityQuery) {
      const taken = await repo.findIdByContractNumber(db, supplierId, contractNumber, excludeId);
      return { available: !taken };
    },

    createContract: (actorId: number, input: CreateContractBody) =>
      runInTx(actorId, async (trx) => {
        await requireKind(trx, input.kind, false);
        await assertNumberFree(trx, input.supplierId, input.contractNumber);
        const row = await repo.insertContract(trx, { ...input, recordedBy: actorId });
        await supplierDocJobs.contract(trx, row.id);
        return row;
      }),

    /** BE-PRC-04: không thu hẹp khi còn phụ lục ngoài khoảng (giá ngoài khoảng do trigger chặn). */
    updateContract: (actorId: number, id: number, input: UpdateContractBody) =>
      runInTx(actorId, async (trx) => {
        const current = found(await repo.findContract(trx, id), 'hợp đồng', id);
        await assertNumberFree(trx, current.supplierId, input.contractNumber, id);
        const range = merged(current, input);
        const outside = await repo.addendaOutside(trx, id, range.validFrom, range.validTo);
        if (outside.length > 0)
          throw new BusinessRuleError(
            `Không thu hẹp hiệu lực hợp đồng: phụ lục ${outside.map((a) => a.addendumNumber).join(', ')} nằm ngoài khoảng mới`,
          );
        const row = found(await repo.updateContract(trx, id, input), 'hợp đồng', id);
        await supplierDocJobs.contract(trx, id);
        return row;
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
        await supplierDocJobs.contract(trx, id, 'DELETE');
      }),

    async listAddenda(contractId: number) {
      found(await repo.findContract(db, contractId), 'hợp đồng', contractId);
      return repo.listAddenda(db, contractId);
    },

    /**
     * BE-PRC-29: HĐ nguyên tắc ký khung rồi NCC gửi phụ lục offer từng đợt, nên không tạo HĐ mới — mỗi
     * phụ lục cùng (HĐ, loại) là một version (max+1) và supersede bản chưa thay thế, để so sánh các đợt.
     */
    createAddendum: (actorId: number, contractId: number, input: CreateAddendumBody) =>
      runInTx(actorId, async (trx) => {
        await requireKind(trx, input.kind, true);
        await requireAddendumInside(trx, contractId, input);
        const version = (await repo.maxAddendumVersion(trx, contractId, input.kind)) + 1;
        const previous = await repo.latestAddendum(trx, contractId, input.kind);
        const row = await repo.insertAddendum(trx, { ...input, priceContractId: contractId, version });
        if (previous) await repo.updateAddendum(trx, previous.id, { supersededBy: row.id });
        await supplierDocJobs.addendum(trx, row.id);
        if (previous) await supplierDocJobs.addendum(trx, previous.id);
        return row;
      }),

    updateAddendum: (actorId: number, id: number, input: UpdateAddendumBody) =>
      runInTx(actorId, async (trx) => {
        const current = found(await repo.findAddendum(trx, id), 'phụ lục', id);
        await requireKind(trx, input.kind, true);
        await requireAddendumInside(trx, current.priceContractId, merged(current, input));
        const row = found(await repo.updateAddendum(trx, id, input), 'phụ lục', id);
        await supplierDocJobs.addendum(trx, id);
        return row;
      }),

    deleteAddendum: (actorId: number, id: number) =>
      runInTx(actorId, async (trx) => {
        found(await repo.findAddendum(trx, id), 'phụ lục', id);
        const servicePrices = await repo.countAddendumPrices(trx, id);
        if (servicePrices > 0)
          throw new ConflictError('Phụ lục đã có giá — không xoá được', { servicePrices });
        await repo.deleteAddendum(trx, id);
        await supplierDocJobs.addendum(trx, id, 'DELETE');
      }),
  };
}

export type ContractsService = ReturnType<typeof createContractsService>;
