import type { Executor } from '../../../db/database.js';

/** Dữ liệu dựng tài liệu từ file NCC gửi (spec BE-AQA §4): HĐ, phụ lục, bảng giá có `document_url`. */
export const fileDocRepository = {
  contract: (db: Executor, id: number) =>
    db
      .selectFrom('priceContract as pc')
      .innerJoin('supplier as s', 's.id', 'pc.supplierId')
      .select([
        'pc.id',
        'pc.contractNumber',
        'pc.validFrom',
        'pc.validTo',
        'pc.documentUrl',
        's.id as supplierId',
        's.name as supplierName',
        's.serviceCategory',
      ])
      .where('pc.id', '=', id)
      .executeTakeFirst(),

  addendum: (db: Executor, id: number) =>
    db
      .selectFrom('contractAddendum as ca')
      .innerJoin('priceContract as pc', 'pc.id', 'ca.priceContractId')
      .innerJoin('supplier as s', 's.id', 'pc.supplierId')
      .select([
        'ca.id',
        'ca.addendumNumber',
        'ca.validFrom',
        'ca.validTo',
        'ca.documentUrl',
        'ca.supersededBy',
        'pc.id as contractId',
        'pc.contractNumber',
        's.id as supplierId',
        's.name as supplierName',
        's.serviceCategory',
      ])
      .where('ca.id', '=', id)
      .executeTakeFirst(),

  priceSheet: (db: Executor, id: number) =>
    db
      .selectFrom('priceSheet as ps')
      .innerJoin('supplier as s', 's.id', 'ps.supplierId')
      .innerJoin('season as se', 'se.id', 'ps.seasonId')
      .innerJoin('priceContract as pc', 'pc.id', 'ps.priceContractId')
      .select([
        'ps.id',
        'ps.status',
        'ps.version',
        'ps.documentUrl',
        'ps.effectiveFrom',
        'ps.effectiveTo',
        'ps.seasonId',
        'se.name as seasonName',
        'se.startDate as seasonStart',
        'se.endDate as seasonEnd',
        'pc.id as contractId',
        'pc.contractNumber',
        's.id as supplierId',
        's.name as supplierName',
        's.serviceCategory',
      ])
      .where('ps.id', '=', id)
      .executeTakeFirst(),

  contractIds: async (db: Executor) =>
    (await db.selectFrom('priceContract').select('id').where('documentUrl', 'is not', null).execute()).map(
      (r) => r.id,
    ),

  addendumIds: async (db: Executor) =>
    (await db.selectFrom('contractAddendum').select('id').where('documentUrl', 'is not', null).execute()).map(
      (r) => r.id,
    ),

  /** Bảng giá đã duyệt (hoặc đã bị bản mới thay — gắn expired) có file đính kèm. */
  priceSheetIds: async (db: Executor) =>
    (
      await db
        .selectFrom('priceSheet')
        .select('id')
        .where('documentUrl', 'is not', null)
        .where('status', 'in', ['APPROVED', 'EXPIRED'])
        .execute()
    ).map((r) => r.id),

  addendumIdsOfContract: async (db: Executor, contractId: number) =>
    (
      await db.selectFrom('contractAddendum').select('id').where('priceContractId', '=', contractId).execute()
    ).map((r) => r.id),
};

export type FileDocRepository = typeof fileDocRepository;
