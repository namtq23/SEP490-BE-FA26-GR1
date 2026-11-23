import { sql } from 'kysely';
import type { Executor } from '../../db/database.js';

/** Cùng ngưỡng mặc định với danh sách HĐ (`expiringWithinDays` của BE-PRC-01). */
const EXPIRING_WITHIN_DAYS = 30;

/**
 * HĐ giá của các NCC trên trang danh sách — đủ trường để FE chọn "HĐ hiện hành" và hiện
 * "Trạng thái HĐ". Trạng thái tính như BE-PRC-01 (theo ngày hiện tại của DB).
 * `supplierIds` phải khác rỗng.
 */
export function findContractsOf(db: Executor, supplierIds: number[]) {
  return db
    .selectFrom('priceContract as c')
    .select([
      'c.id',
      'c.supplierId',
      'c.recordedBy',
      'c.contractNumber',
      'c.kind',
      'c.validFrom',
      'c.validTo',
      'c.negotiating',
      'c.documentUrl',
      'c.note',
      sql<'UPCOMING' | 'ACTIVE' | 'EXPIRING' | 'EXPIRED'>`CASE
        WHEN c.valid_from > CURRENT_DATE THEN 'UPCOMING'
        WHEN c.valid_to < CURRENT_DATE THEN 'EXPIRED'
        WHEN c.valid_to - CURRENT_DATE <= ${EXPIRING_WITHIN_DAYS} THEN 'EXPIRING'
        ELSE 'ACTIVE' END`.as('status'),
      sql<number>`c.valid_to - CURRENT_DATE`.as('daysToExpiry'),
    ])
    .where('c.supplierId', 'in', supplierIds)
    .orderBy('c.validTo', 'desc')
    .orderBy('c.id')
    .execute();
}

/**
 * Lần cập nhật gần nhất của NCC: sửa NCC, sửa HĐ của NCC (theo `audit_log`) hoặc bảng giá của NCC.
 * NCC chưa có dấu vết nào → `lastActivityAt` null. `supplierIds` phải khác rỗng.
 */
export function findLastActivity(db: Executor, supplierIds: number[]) {
  return db
    .selectFrom('supplier as s')
    .select((eb) => [
      's.id as supplierId',
      sql<Date | null>`GREATEST(
        ${eb
          .selectFrom('auditLog as a')
          .whereRef('a.recordId', '=', 's.id')
          .where('a.entityName', '=', 'supplier')
          .select((e) => e.fn.max('a.createdAt').as('t'))},
        ${eb
          .selectFrom('auditLog as a')
          .innerJoin('priceContract as c', 'c.id', 'a.recordId')
          .whereRef('c.supplierId', '=', 's.id')
          .where('a.entityName', '=', 'price_contract')
          .select((e) => e.fn.max('a.createdAt').as('t'))},
        ${eb
          .selectFrom('priceSheet as p')
          .whereRef('p.supplierId', '=', 's.id')
          .select((e) => e.fn.max('p.updatedAt').as('t'))}
      )`.as('lastActivityAt'),
    ])
    .where('s.id', 'in', supplierIds)
    .execute();
}
