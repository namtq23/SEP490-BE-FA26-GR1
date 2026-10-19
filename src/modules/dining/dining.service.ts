import type { Executor } from '../../db/database.js';
import type { TxRunner } from '../../db/transaction.js';
import { countTourGroupServices } from '../../shared/db/usage.repository.js';
import { ConflictError, NotFoundError } from '../../shared/errors/index.js';
import { toPage } from '../../shared/http/pagination.js';
import { requireSupplierOfCategory } from '../suppliers/supplier-category.js';
import type { SuppliersRepository } from '../suppliers/suppliers.repository.js';
import type { DiningRepository } from './dining.repository.js';
import type {
  CreateMenuPackageBody,
  CreateRestaurantBody,
  RestaurantListQuery,
  UpdateMenuPackageBody,
  UpdateRestaurantBody,
} from './dining.schemas.js';

export interface DiningServiceDeps {
  db: Executor;
  runInTx: TxRunner;
  repo: DiningRepository;
  suppliers: Pick<SuppliersRepository, 'findById'>;
}

/** Nhà hàng + gói menu của NCC loại DINING (BE-DIN-01…11). */
export function createDiningService(deps: DiningServiceDeps) {
  const { db, runInTx, repo } = deps;

  const requireDiningSupplier = (executor: Executor, supplierId: number) =>
    requireSupplierOfCategory(deps.suppliers, executor, supplierId, 'DINING');

  async function requireRestaurant(executor: Executor, id: number) {
    const row = await repo.findRestaurant(executor, id);
    if (!row) throw new NotFoundError('nhà hàng', id);
    return row;
  }

  async function requireMenu(executor: Executor, id: number) {
    const row = await repo.findMenu(executor, id);
    if (!row) throw new NotFoundError('gói menu', id);
    return row;
  }

  const menuOut = ({
    restaurantName: _rn,
    restaurantStatus: _rs,
    supplierId: _si,
    supplierCode: _sc,
    supplierName: _sn,
    ...m
  }: Awaited<ReturnType<typeof requireMenu>>) => m;

  return {
    async listBySupplier(supplierId: number) {
      await requireDiningSupplier(db, supplierId);
      return repo.listBySupplier(db, supplierId);
    },

    createRestaurant: (actorId: number, supplierId: number, input: CreateRestaurantBody) =>
      runInTx(actorId, async (trx) => {
        await requireDiningSupplier(trx, supplierId);
        const { id } = await repo.insertRestaurant(trx, { ...input, supplierId });
        return requireRestaurant(trx, id);
      }),

    async search(query: RestaurantListQuery) {
      const { rows, total } = await repo.search(db, query);
      return toPage(rows, total, query);
    },

    async getRestaurant(id: number) {
      const r = await requireRestaurant(db, id);
      const [supplier, menuPackages] = await Promise.all([
        repo.findSupplier(db, r.supplierId),
        repo.listMenus(db, id),
      ]);
      return { ...r, supplier, menuPackages };
    },

    updateRestaurant: (actorId: number, id: number, input: UpdateRestaurantBody) =>
      runInTx(actorId, async (trx) => {
        await requireRestaurant(trx, id);
        await repo.updateRestaurant(trx, id, input);
        return requireRestaurant(trx, id);
      }),

    deleteRestaurant: (actorId: number, id: number) =>
      runInTx(actorId, async (trx) => {
        await requireRestaurant(trx, id);
        const usage = await repo.restaurantUsage(trx, id);
        if (usage.menuPackages + usage.restrictions > 0)
          throw new ConflictError(
            'Nhà hàng còn gói menu hoặc đang bị hạn chế theo đối tác — không xoá được',
            usage,
          );
        await repo.deleteRestaurant(trx, id);
      }),

    async listMenus(restaurantId: number) {
      await requireRestaurant(db, restaurantId);
      return repo.listMenus(db, restaurantId);
    },

    createMenu: (actorId: number, restaurantId: number, input: CreateMenuPackageBody) =>
      runInTx(actorId, async (trx) => {
        await requireRestaurant(trx, restaurantId);
        const { id } = await repo.insertMenu(trx, { ...input, restaurantId });
        return menuOut(await requireMenu(trx, id));
      }),

    async getMenu(id: number) {
      const m = await requireMenu(db, id);
      return {
        ...menuOut(m),
        restaurant: { id: m.restaurantId, name: m.restaurantName, status: m.restaurantStatus },
        supplier: { id: m.supplierId, code: m.supplierCode, name: m.supplierName },
      };
    },

    updateMenu: (actorId: number, id: number, input: UpdateMenuPackageBody) =>
      runInTx(actorId, async (trx) => {
        await requireMenu(trx, id);
        await repo.updateMenu(trx, id, input);
        return menuOut(await requireMenu(trx, id));
      }),

    /** BE-DIN-11: chỉ xoá gói chưa có giá (kể cả đã ẩn), chưa dùng trong tour / dịch vụ đoàn. */
    deleteMenu: (actorId: number, id: number) =>
      runInTx(actorId, async (trx) => {
        await requireMenu(trx, id);
        const usage = {
          ...(await repo.menuUsage(trx, id)),
          tourGroupServices: await countTourGroupServices(trx, 'menu_package_id', id),
        };
        if (usage.servicePrices + usage.tourItems + usage.tourGroupServices > 0)
          throw new ConflictError('Gói menu đã có giá hoặc đang được dùng — ẩn giá thay vì xoá', usage);
        await repo.deleteMenu(trx, id);
      }),
  };
}

export type DiningService = ReturnType<typeof createDiningService>;
