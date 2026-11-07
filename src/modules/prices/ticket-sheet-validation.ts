import type { Executor } from '../../db/database.js';
import { BusinessRuleError } from '../../shared/errors/index.js';
import type { PriceSheetsRepository } from './price-sheets.repository.js';
import type { PriceSheetCellPatch } from './price-sheets.schemas.js';

/** Validate ticket identities and resulting values, not row positions or display names. */
export async function validateTicketPatches(
  db: Executor,
  sheet: { id: number; supplierId: number },
  patches: PriceSheetCellPatch[],
  repo: PriceSheetsRepository,
  complete = false,
) {
  const [items, segments, existing] = await Promise.all([
    repo.listServiceItems(db, 'attraction', sheet.supplierId),
    repo.listSegments(db),
    repo.listCells(db, sheet.id),
  ]);
  const itemIds = new Set(items.map((i) => i.id));
  const segmentIds = new Set(segments.map((s) => s.id));
  const byKey = new Map(existing.map((c) => [`${c.serviceItemId}:${c.marketSegmentId}`, c]));
  const seen = new Set<string>();
  for (const patch of patches) {
    if (!itemIds.has(patch.serviceItemId))
      throw new BusinessRuleError('Loại vé không thuộc nhà cung cấp của bảng giá.');
    if (patch.marketSegmentId == null || !segmentIds.has(patch.marketSegmentId))
      throw new BusinessRuleError('Phân khúc không tồn tại.');
    const key = `${patch.serviceItemId}:${patch.marketSegmentId}`;
    if (seen.has(key)) throw new BusinessRuleError('Trùng loại vé và phân khúc trong dữ liệu nhập.');
    seen.add(key);
    const before = byKey.get(key);
    const after = {
      ...before,
      ...Object.fromEntries(Object.entries(patch).filter(([, v]) => v !== undefined)),
    };
    if (after.singleSupplement != null || after.extraKmPrice != null || after.vehicleTypeId != null)
      throw new BusinessRuleError('Giá vé không có phụ thu phòng đơn, loại xe hoặc km phát sinh.');
    for (const value of [after.commonPrice, after.offerPrice]) {
      if (value != null && (value <= 0 || !Number.isInteger(value)))
        throw new BusinessRuleError('Giá vé VND phải là số nguyên lớn hơn 0; để trống nếu chưa có giá.');
    }
    if ((after.focPaidQuantity == null) !== (after.focFreeQuantity == null))
      throw new BusinessRuleError('FOC phải có đủ số khách trả tiền và số khách miễn phí.');
    if (complete && after.offerPrice == null && after.commonPrice == null)
      throw new BusinessRuleError('Bảng giá vé còn ô chưa có giá.');
  }
  if (complete && (!items.length || seen.size !== itemIds.size * segmentIds.size))
    throw new BusinessRuleError('Bảng giá vé chưa đủ giá cho mọi loại vé và phân khúc.');
}
