import type { Executor } from '../../db/database.js';
import { BusinessRuleError } from '../../shared/errors/index.js';
import type { PriceSheetsRepository } from './price-sheets.repository.js';
import type { PriceSheetCellPatch } from './price-sheets.schemas.js';

/**
 * Bảng giá nhà hàng chỉ có một chiều: suất ăn. Mỗi suất một giá/pax (USD), không chia phân khúc
 * thị trường — nên patch phải để `marketSegmentId` trống và mỗi suất chỉ xuất hiện một lần.
 * Đủ giá = mọi suất ăn của NCC đều có giá (khác bảng giá vé: mục × phân khúc).
 */
export async function validateRestaurantPatches(
  db: Executor,
  sheet: { id: number; supplierId: number },
  patches: PriceSheetCellPatch[],
  repo: PriceSheetsRepository,
  complete = false,
) {
  const [items, existing] = await Promise.all([
    repo.listServiceItems(db, 'restaurant', sheet.supplierId),
    repo.listCells(db, sheet.id),
  ]);
  const itemIds = new Set(items.map((i) => i.id));
  const byItem = new Map(existing.map((c) => [c.serviceItemId, c]));
  const seen = new Set<number>();
  for (const patch of patches) {
    if (!itemIds.has(patch.serviceItemId))
      throw new BusinessRuleError('Suất ăn không thuộc nhà cung cấp của bảng giá.');
    if (patch.marketSegmentId != null)
      throw new BusinessRuleError('Bảng giá nhà hàng không chia phân khúc thị trường.');
    if (seen.has(patch.serviceItemId)) throw new BusinessRuleError('Trùng suất ăn trong dữ liệu nhập.');
    seen.add(patch.serviceItemId);
    const after = {
      ...byItem.get(patch.serviceItemId),
      ...Object.fromEntries(Object.entries(patch).filter(([, v]) => v !== undefined)),
    };
    if (after.singleSupplement != null || after.extraKmPrice != null || after.vehicleTypeId != null)
      throw new BusinessRuleError('Giá suất ăn không có phụ thu phòng đơn, loại xe hoặc km phát sinh.');
    for (const value of [after.commonPrice, after.offerPrice]) {
      if (value != null && value <= 0)
        throw new BusinessRuleError('Giá/pax phải lớn hơn 0; để trống nếu chưa có giá.');
    }
    if ((after.focPaidQuantity == null) !== (after.focFreeQuantity == null))
      throw new BusinessRuleError('FOC phải có đủ số khách trả tiền và số khách miễn phí.');
    if (complete && after.offerPrice == null && after.commonPrice == null)
      throw new BusinessRuleError('Bảng giá nhà hàng còn suất ăn chưa có giá.');
  }
  if (complete && (!items.length || seen.size !== itemIds.size))
    throw new BusinessRuleError('Bảng giá nhà hàng chưa đủ giá cho mọi suất ăn.');
}
