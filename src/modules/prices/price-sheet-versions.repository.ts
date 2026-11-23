import { sql } from 'kysely';
import type { Executor } from '../../db/database.js';
import { effectiveStatusOf } from './price-sheets.repository.js';

/** Bản đã duyệt: duyệt bản mới thì bản cũ cùng HĐ × phụ lục × mùa chuyển EXPIRED (approve-sheet). */
const APPROVED_STATUSES = ['APPROVED', 'EXPIRED'] as const;

/** UC-K03 — mọi bảng giá của một NCC (mọi HĐ, phụ lục, mùa), mới nhất trước. */
export const priceSheetVersionsRepository = {
  listBySupplier(db: Executor, supplierId: number, approvedOnly: boolean) {
    const status = effectiveStatusOf('ps');
    let q = db
      .selectFrom('priceSheet as ps')
      .innerJoin('priceContract as pc', 'pc.id', 'ps.priceContractId')
      .innerJoin('season as se', 'se.id', 'ps.seasonId')
      .leftJoin('contractAddendum as ad', 'ad.id', 'ps.contractAddendumId')
      .leftJoin('appUser as u', 'u.id', 'ps.approvedBy')
      .where('ps.supplierId', '=', supplierId);
    // Sale chỉ thấy bản đã duyệt — kể cả bản đã bị thay (lưu EXPIRED); nháp/trả về là việc nội bộ bộ phận giá.
    if (approvedOnly) q = q.where('ps.status', 'in', APPROVED_STATUSES);
    return q
      .select([
        'ps.id as sheetId',
        'ps.seasonId',
        'se.name as seasonName',
        'ps.version',
        status.as('status'),
        'ps.effectiveFrom',
        'ps.effectiveTo',
        'pc.contractNumber as contractCode',
        'ad.addendumNumber',
        'ad.version as addendumVersion',
        'ps.approvedBy',
        'ps.approvedAt',
        'u.firstName',
        'u.middleName',
        'u.lastName',
      ])
      .select((eb) =>
        eb
          .exists(
            eb
              .selectFrom('priceSheet as newer')
              .select('newer.id')
              .whereRef('newer.priceContractId', '=', 'ps.priceContractId')
              .whereRef('newer.seasonId', '=', 'ps.seasonId')
              .where(sql<boolean>`newer.contract_addendum_id is not distinct from ps.contract_addendum_id`)
              .whereRef('newer.version', '>', 'ps.version')
              .where('newer.status', 'in', APPROVED_STATUSES),
          )
          .as('superseded'),
      )
      .orderBy(sql`ps.effective_from desc nulls first`)
      .orderBy('ps.version', 'desc')
      .orderBy('ps.id', 'desc')
      .execute();
  },
};
