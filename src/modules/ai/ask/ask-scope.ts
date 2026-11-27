import type { Executor } from '../../../db/database.js';
import { NotFoundError } from '../../../shared/errors/index.js';
import { askScopeRepository as repo } from './ask-scope.repository.js';

export interface AskScopeInput {
  quotationId?: number | null;
  quotationItemId?: number | null;
  supplierId?: number | null;
  date?: string | null;
  includeExpired?: boolean | null;
}

export interface ResolvedScope {
  /** Rỗng = toàn kho người hỏi được xem. */
  supplierIds: number[];
  date: string | null;
  marketSegmentId: number | null;
  includeExpired: boolean;
}

const iso = (d: string | Date | null | undefined) =>
  d instanceof Date ? d.toISOString().slice(0, 10) : d ? String(d).slice(0, 10) : null;

/**
 * Phạm vi câu hỏi (spec BE-AQA §5 bước 2): dòng báo giá → NCC của dòng + ngày đi + phân khúc; báo giá → các NCC
 * của báo giá + ngày đi; NCC → chỉ NCC đó; không có → toàn kho. `date` gửi kèm thắng ngày đi của báo giá;
 * ngày ghi rõ trong câu hỏi lại thắng cả hai (chọn ở ask.service).
 */
export async function resolveScope(db: Executor, s: AskScopeInput): Promise<ResolvedScope> {
  const base = { includeExpired: s.includeExpired === true };
  if (s.quotationItemId) {
    const item = await repo.quotationItem(db, s.quotationItemId);
    if (!item) throw new NotFoundError('dòng báo giá', s.quotationItemId);
    return {
      ...base,
      supplierIds: item.supplierId ? [Number(item.supplierId)] : [],
      date: s.date ?? iso(item.startDate),
      marketSegmentId: item.marketSegmentId,
    };
  }
  if (s.quotationId) {
    const q = await repo.quotation(db, s.quotationId);
    if (!q) throw new NotFoundError('báo giá', s.quotationId);
    return {
      ...base,
      supplierIds: await repo.quotationSupplierIds(db, q.id),
      date: s.date ?? iso(q.startDate),
      marketSegmentId: q.marketSegmentId,
    };
  }
  if (s.supplierId) {
    const [sup] = await repo.suppliers(db, [s.supplierId]);
    if (!sup) throw new NotFoundError('nhà cung cấp', s.supplierId);
    return { ...base, supplierIds: [sup.id], date: s.date ?? null, marketSegmentId: null };
  }
  return { ...base, supplierIds: [], date: s.date ?? null, marketSegmentId: null };
}

/** Bộ phận phụ trách theo loại dịch vụ của NCC (như prices/repository-scope). */
const DEPARTMENT_OF: Record<string, string> = {
  ACCOMMODATION: 'LUU_TRU',
  TRANSPORT: 'XE_VISA',
  VISA: 'XE_VISA',
  DINING: 'NHA_HANG_CANH_DIEM',
  ATTRACTION: 'NHA_HANG_CANH_DIEM',
};

/** Gợi ý hỏi ai khi không tìm thấy: bộ phận phụ trách NCC đầu tiên trong phạm vi. */
export async function suggestContact(db: Executor, supplierIds: number[]) {
  const [sup] = await repo.suppliers(db, supplierIds.slice(0, 1));
  const code = sup ? DEPARTMENT_OF[sup.serviceCategory] : undefined;
  if (!code) return null;
  const dept = await repo.departmentByCode(db, code);
  return dept ? { departmentCode: dept.code, departmentName: dept.name } : null;
}
