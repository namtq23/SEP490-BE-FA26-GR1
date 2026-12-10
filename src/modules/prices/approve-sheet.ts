import type { Executor } from '../../db/database.js';
import { supplierDocJobs } from '../ai/sources/supplier-doc-jobs.js';
import type { ApprovalsRepository } from './approvals.repository.js';
import { pricingUnitOf, type PriceSheetsRepository } from './price-sheets.repository.js';
import { assertVehicleTypes } from './vehicle-sheet-validation.js';

/**
 * Phần "ghi nhận đã duyệt" dùng chung cho hai lối vào: người duyệt bấm Duyệt ở hàng đợi
 * (approvals.service) và bảng giá tự duyệt ngay khi gửi (price-sheets.service, quyền price_sheet.submit_direct).
 * Mọi kiểm tra nghiệp vụ (trạng thái, khoảng hiệu lực) do phía gọi làm trước.
 */
/**
 * Khoảng hiệu lực tối đa của một bảng giá = giao của hợp đồng và mùa.
 * Dùng cho cả hàng đợi duyệt (kiểm tra ngày người duyệt chọn) và luồng tự duyệt (lấy trọn khoảng).
 */
export function effectiveRange(
  contract: { validFrom: string; validTo: string },
  season: { startDate: string; endDate: string },
): { from: string; to: string } {
  return {
    from: contract.validFrom > season.startDate ? contract.validFrom : season.startDate,
    to: contract.validTo < season.endDate ? contract.validTo : season.endDate,
  };
}

export interface ApplyApprovalInput {
  sheet: {
    id: number;
    priceContractId: number;
    seasonId: number;
    serviceType: string;
    currencyCode: string;
  };
  actorId: number;
  effectiveFrom: string;
  effectiveTo: string;
  note?: string | null;
}

export async function applyApproval(
  trx: Executor,
  input: ApplyApprovalInput,
  repos: { priceSheets: PriceSheetsRepository; approvals: ApprovalsRepository },
) {
  const { sheet, actorId, effectiveFrom, effectiveTo } = input;
  const note = input.note ?? null;
  if (sheet.serviceType === 'vehicle') {
    const full = await repos.priceSheets.findPriceSheet(trx, sheet.id);
    const routes = full ? await repos.priceSheets.listServiceItems(trx, 'vehicle', full.supplierId) : [];
    assertVehicleTypes(
      await repos.priceSheets.listCells(trx, sheet.id),
      (id) => routes.find((r) => r.id === id)?.name ?? `#${id}`,
    );
  }

  // Bảng giá đã duyệt trước đó của cùng HĐ x mùa bị thay thế hoàn toàn.
  const others = await repos.priceSheets.otherApprovedSheets(
    trx,
    sheet.priceContractId,
    sheet.seasonId,
    sheet.id,
  );
  for (const o of others) {
    await repos.priceSheets.updatePriceSheet(trx, o.id, { status: 'EXPIRED' });
    await repos.priceSheets.insertHistory(trx, { priceSheetId: o.id, action: 'expired', actorId });
    await supplierDocJobs.priceSheet(trx, o.id);
  }
  // Giá cũ của HĐ × mùa sắp bị ẩn → worker xoá đoạn điều kiện của chúng (BE-AQA-01).
  await supplierDocJobs.beforeDeactivate(trx, sheet.priceContractId, sheet.seasonId);
  await repos.approvals.deactivateServicePrices(trx, sheet.priceContractId, sheet.seasonId);

  const cells = await repos.priceSheets.listCells(trx, sheet.id);
  const pricingUnit = pricingUnitOf(sheet.serviceType as never);
  for (const cell of cells) {
    const unitPrice = cell.commonPrice ?? cell.offerPrice ?? null;
    if (unitPrice === null) continue;
    const price = await repos.approvals.materializeServicePrice(trx, {
      priceContractId: sheet.priceContractId,
      seasonId: sheet.seasonId,
      marketSegmentId: cell.marketSegmentId,
      roomTypeId: cell.roomTypeId,
      vehicleRouteId: cell.vehicleRouteId,
      vehicleTypeId: cell.vehicleTypeId,
      visaServiceId: cell.visaServiceId,
      menuPackageId: cell.menuPackageId,
      ticketTypeId: cell.ticketTypeId,
      unitPrice,
      offerPrice: cell.offerPrice,
      currencyCode: sheet.currencyCode,
      pricingUnit,
      singleSupplement: cell.singleSupplement,
      focPaidQuantity: cell.focPaidQuantity,
      focFreeQuantity: cell.focFreeQuantity,
      extraKmPrice: cell.extraKmPrice,
      validFrom: effectiveFrom,
      validTo: effectiveTo,
      conditions: cell.note,
      isActive: true,
      updatedBy: actorId,
    });
    if (cell.note?.trim()) await supplierDocJobs.servicePrices(trx, [price.id]);
  }

  const updated = await repos.priceSheets.updatePriceSheet(trx, sheet.id, {
    status: 'APPROVED',
    approvedBy: actorId,
    approvedAt: new Date(),
    effectiveFrom,
    effectiveTo,
    approvalNote: note,
    returnReason: null,
    returnNote: null,
    returnBy: null,
    returnAt: null,
  });
  await supplierDocJobs.priceSheet(trx, sheet.id);
  // Lịch sử chỉ có 10 action trong CHECK của DB: luồng tự duyệt ghi 'approved' và nói rõ ở note.
  await repos.priceSheets.insertHistory(trx, {
    priceSheetId: sheet.id,
    action: 'approved',
    actorId,
    note,
    effectiveFrom,
    effectiveTo,
  });
  return updated;
}
