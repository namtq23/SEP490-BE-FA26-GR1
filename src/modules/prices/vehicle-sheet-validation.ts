import type { Executor } from '../../db/database.js';
import { BusinessRuleError } from '../../shared/errors/index.js';
import type { PriceSheetsRepository } from './price-sheets.repository.js';
import type { PriceSheetCellPatch } from './price-sheets.schemas.js';

type CellLike = {
  vehicleRouteId: number | null;
  vehicleTypeId: number | null;
  commonPrice: number | string | null;
  offerPrice: number | string | null;
};

/**
 * Bảng giá xe: mỗi giá phải gắn loại xe (báo giá chọn xe đủ chỗ và trợ lý AI chỉ dùng tuyến có giá theo loại xe).
 * Ô nhập ở ma trận không gửi loại xe → lấy loại xe của ô khác cùng tuyến (trong lượt lưu hoặc đã có trong bảng giá).
 * Tuyến chưa có ô nào chọn loại xe thì để trống; bước duyệt sẽ chặn (assertVehicleTypes).
 */
export async function fillVehicleTypes(
  db: Executor,
  sheet: { id: number },
  patches: PriceSheetCellPatch[],
  repo: Pick<PriceSheetsRepository, 'listCells'>,
): Promise<PriceSheetCellPatch[]> {
  const byRoute = new Map<number, number>();
  for (const c of await repo.listCells(db, sheet.id))
    if (c.vehicleRouteId != null && c.vehicleTypeId != null && !byRoute.has(c.vehicleRouteId))
      byRoute.set(c.vehicleRouteId, c.vehicleTypeId);
  // Loại xe chọn trong chính lượt lưu thắng loại xe cũ của tuyến.
  for (const p of patches) if (p.vehicleTypeId != null) byRoute.set(p.serviceItemId, p.vehicleTypeId);
  return patches.map((p) =>
    p.vehicleTypeId === undefined && byRoute.has(p.serviceItemId)
      ? { ...p, vehicleTypeId: byRoute.get(p.serviceItemId)! }
      : p,
  );
}

/** Chặn duyệt bảng giá xe khi còn ô có giá mà chưa chọn loại xe. */
export function assertVehicleTypes(cells: CellLike[], routeName: (id: number) => string) {
  const missing = [
    ...new Set(
      cells
        .filter((c) => c.vehicleRouteId != null && c.vehicleTypeId == null)
        .filter((c) => c.commonPrice != null || c.offerPrice != null)
        .map((c) => c.vehicleRouteId!),
    ),
  ];
  if (missing.length)
    throw new BusinessRuleError(
      `Chưa chọn loại xe cho tuyến: ${missing.map(routeName).join(', ')}. Chọn loại xe ở đầu hàng tuyến rồi gửi lại.`,
    );
}
