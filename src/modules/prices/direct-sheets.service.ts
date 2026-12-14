import type { Executor } from '../../db/database.js';
import type { DirectSheetRow, DirectSheetsRepository } from './direct-sheets.repository.js';
import type { DirectSheet } from './direct-sheets.schemas.js';

const todayIso = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Ho_Chi_Minh' }).format(new Date());

type IdParts = Pick<DirectSheetRow, 'serviceType' | 'supplierId' | 'contractId' | 'seasonId' | 'validFrom' | 'validTo'>;

/** Id gộp ổn định giữa các lần gọi để FE làm khoá dòng. */
export const directSheetId = (r: IdParts) =>
  `direct:${r.serviceType}:${r.supplierId}:${r.contractId ?? 0}:${r.seasonId ?? 0}:${r.validFrom}:${r.validTo}`;

/** Giá trực tiếp luôn "Đã duyệt"; hết hạn khi ngày kết thúc đã qua. */
export function toDirectSheet(r: DirectSheetRow, today = todayIso()): DirectSheet {
  return {
    id: directSheetId(r),
    origin: 'direct',
    serviceType: r.serviceType,
    supplierId: r.supplierId,
    supplierName: r.supplierName,
    supplierCode: r.supplierCode,
    supplierCountryId: r.supplierCountryId,
    contractId: r.contractId,
    contractCode: r.contractCode,
    seasonId: r.seasonId,
    seasonName: r.seasonName,
    validFrom: r.validFrom,
    validTo: r.validTo,
    priceCount: Number(r.priceCount),
    status: r.validTo < today ? 'EXPIRED' : 'APPROVED',
    updatedAt: new Date(r.updatedAt).toISOString(),
  };
}

export function createDirectSheetsService(deps: { db: Executor; repo: DirectSheetsRepository }) {
  return {
    /** `allowedTypes` = loại dịch vụ người dùng được xem theo bộ phận; null = tất cả. */
    async list(allowedTypes: string[] | null): Promise<DirectSheet[]> {
      const rows = await deps.repo.list(deps.db);
      return rows.filter((r) => !allowedTypes || allowedTypes.includes(r.serviceType)).map((r) => toDirectSheet(r));
    },
  };
}
