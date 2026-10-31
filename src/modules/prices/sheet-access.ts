import type { Executor } from '../../db/database.js';
import { ForbiddenError, NotFoundError } from '../../shared/errors/index.js';
import { pricesRepository } from './prices.repository.js';
import {
  priceSheetsRepository as repo,
  serviceTypeOfCategory,
  type PriceSheetServiceType,
} from './price-sheets.repository.js';
import { repositoryCategories } from './repository-scope.js';

/** Server-derived department scope for sheets; no client-provided role/department is trusted. */
export function createSheetAccess(db: Executor) {
  async function types(actorId: number): Promise<PriceSheetServiceType[] | null> {
    const categories = repositoryCategories(await pricesRepository.repositoryAccess(db, actorId));
    return categories?.map(serviceTypeOfCategory) ?? null;
  }
  async function assertType(actorId: number, type: string) {
    const allowed = await types(actorId);
    if (allowed && !allowed.includes(type as PriceSheetServiceType))
      throw new ForbiddenError('Bảng giá nằm ngoài bộ phận của bạn.');
  }
  async function supplier(actorId: number, id: number) {
    const row = await repo.findSupplierCategory(db, id);
    if (!row) throw new NotFoundError('nhà cung cấp', id);
    await assertType(actorId, serviceTypeOfCategory(row.serviceCategory));
  }
  return {
    types,
    supplier,
    async sheet(actorId: number, id: number) {
      const row = await repo.findPriceSheet(db, id);
      if (!row) throw new NotFoundError('bảng giá', id);
      await assertType(actorId, row.serviceType);
    },
    async contract(actorId: number, id: number) {
      const row = await repo.findContractRange(db, id);
      if (!row) throw new NotFoundError('hợp đồng', id);
      await supplier(actorId, row.supplierId);
    },
  };
}
export type SheetAccess = ReturnType<typeof createSheetAccess>;
