import type { Executor } from '../../db/database.js';
import { BusinessRuleError, NotFoundError } from '../../shared/errors/index.js';
import type { SuppliersRepository } from './suppliers.repository.js';

export type ServiceCategory = 'ACCOMMODATION' | 'TRANSPORT' | 'VISA' | 'DINING' | 'ATTRACTION';

/**
 * BE-SUP-14 — dùng chung cho mọi module dịch vụ con (lưu trú, vận chuyển, visa, ăn uống, cảnh điểm):
 * NCC không tồn tại → 404; sai loại → 422 kèm details. NCC INACTIVE vẫn được thêm dịch vụ.
 * DB còn khoá ngoại phức hợp (supplier_id, supplier_category) làm lớp chặn cuối.
 */
export async function requireSupplierOfCategory(
  suppliers: Pick<SuppliersRepository, 'findById'>,
  executor: Executor,
  supplierId: number,
  expectedCategory: ServiceCategory,
) {
  const supplier = await suppliers.findById(executor, supplierId);
  if (!supplier) throw new NotFoundError('nhà cung cấp', supplierId);
  if (supplier.serviceCategory !== expectedCategory) {
    throw new BusinessRuleError(
      `Nhà cung cấp ${supplier.code} thuộc loại ${supplier.serviceCategory}, không phải ${expectedCategory}`,
      {
        supplierId,
        supplierCode: supplier.code,
        expectedCategory,
        actualCategory: supplier.serviceCategory,
      },
    );
  }
  return supplier;
}
