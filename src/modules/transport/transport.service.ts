import type { Executor } from '../../db/database.js';
import type { TxRunner } from '../../db/transaction.js';
import { ConflictError, NotFoundError } from '../../shared/errors/index.js';
import { toPage } from '../../shared/http/pagination.js';
import { requireSupplierOfCategory } from '../suppliers/supplier-category.js';
import type { SuppliersRepository } from '../suppliers/suppliers.repository.js';
import type { TransportRepository } from './transport.repository.js';
import type {
  CreateVehicleRouteBody,
  CreateVehicleTypeBody,
  UpdateVehicleRouteBody,
  UpdateVehicleTypeBody,
  VehicleRouteListQuery,
} from './transport.schemas.js';

export interface TransportServiceDeps {
  db: Executor;
  runInTx: TxRunner;
  repo: TransportRepository;
  suppliers: Pick<SuppliersRepository, 'findById'>;
}

/** Tuyến xe của NCC loại TRANSPORT (BE-TRN-01…06). */
export function createTransportService(deps: TransportServiceDeps) {
  const { db, runInTx, repo } = deps;

  const requireTransportSupplier = (executor: Executor, supplierId: number) =>
    requireSupplierOfCategory(deps.suppliers, executor, supplierId, 'TRANSPORT');

  async function requireRoute(executor: Executor, id: number) {
    const route = await repo.find(executor, id);
    if (!route) throw new NotFoundError('tuyến xe', id);
    return route;
  }

  return {
    async listBySupplier(supplierId: number) {
      await requireTransportSupplier(db, supplierId);
      return repo.listBySupplier(db, supplierId);
    },

    createRoute: (actorId: number, supplierId: number, input: CreateVehicleRouteBody) =>
      runInTx(actorId, async (trx) => {
        await requireTransportSupplier(trx, supplierId);
        return repo.insert(trx, { ...input, supplierId });
      }),

    async search(query: VehicleRouteListQuery) {
      const { rows, total } = await repo.search(db, query);
      return toPage(rows, total, query);
    },

    async getRoute(id: number) {
      const route = await requireRoute(db, id);
      const [supplier, priced, usage] = await Promise.all([
        repo.findSupplierOf(db, route.supplierId),
        repo.pricedVehicleTypes(db, id),
        repo.usage(db, id),
      ]);
      return {
        ...route,
        supplier,
        pricedVehicleTypes: priced.map((t) => ({ ...t, activePriceCount: Number(t.activePriceCount) })),
        usage,
      };
    },

    updateRoute: (actorId: number, id: number, input: UpdateVehicleRouteBody) =>
      runInTx(actorId, async (trx) => {
        const row = await repo.update(trx, id, input);
        if (!row) throw new NotFoundError('tuyến xe', id);
        return row;
      }),

    /** BE-TRN-06: chỉ xoá tuyến chưa có giá / chưa dùng; nên ẩn giá thay vì xoá tuyến đã dùng. */
    deleteRoute: (actorId: number, id: number) =>
      runInTx(actorId, async (trx) => {
        await requireRoute(trx, id);
        const usage = await repo.usage(trx, id);
        if (usage.servicePriceCount + usage.tourItemCount + usage.tourGroupServiceCount > 0)
          throw new ConflictError('Tuyến đã có giá hoặc đang được dùng — ẩn giá thay vì xoá tuyến', usage);
        await repo.delete(trx, id);
      }),

    // ---- Vehicle Types ----
    listVehicleTypes: () => repo.listVehicleTypes(db),

    createVehicleType: (actorId: number, input: CreateVehicleTypeBody) =>
      runInTx(actorId, (trx) => repo.insertVehicleType(trx, input)),

    updateVehicleType: (actorId: number, id: number, input: UpdateVehicleTypeBody) =>
      runInTx(actorId, async (trx) => {
        const row = await repo.updateVehicleType(trx, id, input);
        if (!row) throw new NotFoundError('loại xe', id);
        return row;
      }),
  };
}

export type TransportService = ReturnType<typeof createTransportService>;
