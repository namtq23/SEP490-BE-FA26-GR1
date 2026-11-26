import type { Executor } from '../../db/database.js';
import type { TxRunner } from '../../db/transaction.js';
import { countTourGroupServices } from '../../shared/db/usage.repository.js';
import { BusinessRuleError, ConflictError, NotFoundError } from '../../shared/errors/index.js';
import { toPage } from '../../shared/http/pagination.js';
import { supplierDocJobs } from '../ai/sources/supplier-doc-jobs.js';
import { requireSupplierOfCategory } from '../suppliers/supplier-category.js';
import type { SuppliersRepository } from '../suppliers/suppliers.repository.js';
import type { VisaRepository } from './visa.repository.js';
import {
  RECORD_STATUSES,
  type CreateVisaServiceBody,
  type UpdateVisaServiceBody,
  type VisaServiceListQuery,
} from './visa.schemas.js';

export interface VisaServiceDeps {
  db: Executor;
  runInTx: TxRunner;
  repo: VisaRepository;
  suppliers: Pick<SuppliersRepository, 'findById'>;
}

/** Dịch vụ visa của NCC loại VISA (BE-VIS-01…06). Hồ sơ visa (BE-VIS-07…17) làm sau. */
export function createVisaService(deps: VisaServiceDeps) {
  const { db, runInTx, repo } = deps;

  const requireVisaSupplier = (executor: Executor, supplierId: number) =>
    requireSupplierOfCategory(deps.suppliers, executor, supplierId, 'VISA');

  async function requireService(executor: Executor, id: number) {
    const row = await repo.find(executor, id);
    if (!row) throw new NotFoundError('dịch vụ visa', id);
    return row;
  }

  /** Loại visa phải tồn tại — báo 422 rõ ràng thay vì 409 FK. */
  async function requireVisaType(executor: Executor, visaTypeId: number | undefined) {
    if (visaTypeId !== undefined && !(await repo.visaTypeExists(executor, visaTypeId)))
      throw new BusinessRuleError(`Loại visa #${visaTypeId} không tồn tại`, { visaTypeId });
  }

  async function requireCountry(executor: Executor, countryId: number | null | undefined) {
    if (countryId != null && !(await repo.countryExists(executor, countryId)))
      throw new BusinessRuleError(`Quốc gia #${countryId} không tồn tại`, { countryId });
  }

  return {
    listVisaTypes: () => repo.listVisaTypes(db),

    async listBySupplier(supplierId: number) {
      await requireVisaSupplier(db, supplierId);
      return repo.listBySupplier(db, supplierId);
    },

    createService: (actorId: number, supplierId: number, input: CreateVisaServiceBody) =>
      runInTx(actorId, async (trx) => {
        await requireVisaSupplier(trx, supplierId);
        await requireVisaType(trx, input.visaTypeId);
        await requireCountry(trx, input.countryId);
        const { id } = await repo.insert(trx, { ...input, supplierId });
        await supplierDocJobs.visa(trx, id);
        return requireService(trx, id);
      }),

    async search(query: VisaServiceListQuery) {
      const { rows, total } = await repo.search(db, query);
      return toPage(rows, total, query);
    },

    async getService(id: number) {
      const s = await requireService(db, id);
      const [supplier, activePriceCount, counts] = await Promise.all([
        repo.findSupplier(db, s.supplierId),
        repo.activePriceCount(db, id),
        repo.recordCountsByStatus(db, id),
      ]);
      const recordCounts = Object.fromEntries(RECORD_STATUSES.map((st) => [st, 0])) as Record<
        (typeof RECORD_STATUSES)[number],
        number
      >;
      for (const c of counts)
        if (c.status in recordCounts) recordCounts[c.status as keyof typeof recordCounts] = Number(c.n);
      return { ...s, supplier, activePriceCount, recordCounts };
    },

    updateService: (actorId: number, id: number, input: UpdateVisaServiceBody) =>
      runInTx(actorId, async (trx) => {
        await requireService(trx, id);
        await requireVisaType(trx, input.visaTypeId);
        await requireCountry(trx, input.countryId);
        await repo.update(trx, id, input);
        await supplierDocJobs.visa(trx, id);
        return requireService(trx, id);
      }),

    /** BE-VIS-06: chỉ xoá dịch vụ chưa có giá / tour / hồ sơ visa / dịch vụ đoàn. */
    deleteService: (actorId: number, id: number) =>
      runInTx(actorId, async (trx) => {
        await requireService(trx, id);
        const usage = {
          ...(await repo.usage(trx, id)),
          tourGroupServiceCount: await countTourGroupServices(trx, 'visa_service_id', id),
        };
        if (Object.values(usage).some((v) => v > 0))
          throw new ConflictError(
            'Dịch vụ visa đã có giá, hồ sơ hoặc đang được dùng — không xoá được',
            usage,
          );
        await repo.delete(trx, id);
        await supplierDocJobs.visa(trx, id, 'DELETE');
      }),
  };
}

export type VisaService = ReturnType<typeof createVisaService>;
