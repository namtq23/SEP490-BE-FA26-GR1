import type { Executor } from '../../db/database.js';
import { ForbiddenError } from '../../shared/errors/index.js';
import { pricesRepository } from '../prices/prices.repository.js';
import { repositoryCategories } from '../prices/repository-scope.js';

/**
 * Bộ phận của người dùng có quản lý loại dịch vụ này không (lấy từ DB, không tin client).
 * Quản trị / Tổng quản / Sale không giới hạn bộ phận; Quản lý & Nhân viên giá chỉ trong bộ phận của mình.
 */
export function createSupplierScope(db: Executor) {
  return async function assertCategory(actorId: number, serviceCategory: string) {
    const allowed = repositoryCategories(await pricesRepository.repositoryAccess(db, actorId));
    if (allowed && !allowed.includes(serviceCategory))
      throw new ForbiddenError('Nhà cung cấp nằm ngoài bộ phận của bạn.');
  };
}
export type SupplierScope = ReturnType<typeof createSupplierScope>;
