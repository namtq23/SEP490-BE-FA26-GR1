import type { Executor } from '../../db/database.js';
import type { TxRunner } from '../../db/transaction.js';
import { NotFoundError } from '../../shared/errors/index.js';
import { toPage } from '../../shared/http/pagination.js';
import type { PricesRepository } from './prices.repository.js';
import type {
  ContractListQuery,
  CreateContractBody,
  CreateServicePriceBody,
  PriceRepositoryQuery,
  ServicePriceListQuery,
  UpdateContractBody,
  UpdateServicePriceBody,
} from './prices.schemas.js';

export interface PricesServiceDeps {
  db: Executor;
  runInTx: TxRunner;
  repo: PricesRepository;
}

const found = <T>(row: T | undefined, entity: string, id: number): T => {
  if (!row) throw new NotFoundError(entity, id);
  return row;
};

/**
 * Quy tắc giá (hiệu lực trong HĐ/phụ lục/mùa, chống chồng hiệu lực, dịch vụ đúng NCC)
 * do trigger check_service_price trong DB kiểm tra → lỗi P0001 → 422.
 */
export function createPricesService(deps: PricesServiceDeps) {
  const { db, runInTx, repo } = deps;

  return {
    async listContracts(query: ContractListQuery) {
      const { rows, total } = await repo.listContracts(db, query);
      return toPage(rows, total, query);
    },
    getContract: async (id: number) => found(await repo.findContract(db, id), 'hợp đồng', id),
    createContract: (actorId: number, input: CreateContractBody) =>
      runInTx(actorId, (trx) => repo.insertContract(trx, { ...input, recordedBy: actorId })),
    updateContract: (actorId: number, id: number, input: UpdateContractBody) =>
      runInTx(actorId, async (trx) => found(await repo.updateContract(trx, id, input), 'hợp đồng', id)),

    async listServicePrices(query: ServicePriceListQuery) {
      const { rows, total } = await repo.listServicePrices(db, query);
      return toPage(rows, total, query);
    },
    getServicePrice: async (id: number) => found(await repo.findServicePrice(db, id), 'giá dịch vụ', id),
    createServicePrice: (actorId: number, input: CreateServicePriceBody) =>
      runInTx(actorId, (trx) => repo.insertServicePrice(trx, { ...input, updatedBy: actorId })),
    updateServicePrice: (actorId: number, id: number, input: UpdateServicePriceBody) =>
      runInTx(actorId, async (trx) =>
        found(await repo.updateServicePrice(trx, id, { ...input, updatedBy: actorId }), 'giá dịch vụ', id),
      ),
    /** Không xoá giá: ẩn khỏi kho giá bằng is_active=false (giá có thể đã dùng trong báo giá). */
    setServicePriceActive: (actorId: number, id: number, isActive: boolean) =>
      runInTx(actorId, async (trx) =>
        found(await repo.updateServicePrice(trx, id, { isActive, updatedBy: actorId }), 'giá dịch vụ', id),
      ),

    async searchRepository(query: PriceRepositoryQuery) {
      const { rows, total } = await repo.searchRepository(db, query);
      return toPage(rows, total, query);
    },
  };
}

export type PricesService = ReturnType<typeof createPricesService>;
