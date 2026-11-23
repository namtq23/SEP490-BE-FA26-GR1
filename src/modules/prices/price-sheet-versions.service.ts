import type { Executor } from '../../db/database.js';
import type { PriceSheetVersion } from './price-sheet-versions.schemas.js';
import { priceSheetVersionsRepository as repo } from './price-sheet-versions.repository.js';

type Row = Awaited<ReturnType<typeof repo.listBySupplier>>[number];

/** Dòng DB → phiên bản hiển thị: ghép nhãn đợt offer và họ tên người duyệt. */
export function toPriceSheetVersion(r: Row): PriceSheetVersion {
  const name = [r.firstName, r.middleName, r.lastName].filter(Boolean).join(' ');
  return {
    sheetId: r.sheetId,
    seasonId: r.seasonId,
    seasonName: r.seasonName,
    version: r.version,
    status: r.status,
    effectiveFrom: r.effectiveFrom,
    effectiveTo: r.effectiveTo,
    contractCode: r.contractCode,
    addendumLabel: r.addendumNumber ? `${r.addendumNumber} · v${r.addendumVersion}` : null,
    approvedBy: r.approvedBy,
    approvedByName: name || null,
    approvedAt: r.approvedAt ? new Date(r.approvedAt).toISOString() : null,
    superseded: !!r.superseded,
  };
}

/** UC-K03 — lịch sử phiên bản bảng giá theo NCC. `approvedOnly` cho người không thuộc bộ phận giá. */
export function createPriceSheetVersionsService(db: Executor) {
  return {
    async listBySupplier(supplierId: number, approvedOnly: boolean) {
      return (await repo.listBySupplier(db, supplierId, approvedOnly)).map(toPriceSheetVersion);
    },
  };
}
