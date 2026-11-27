import type { Insertable } from 'kysely';
import type { DB, Executor } from '../../db/database.js';
import { cellItemActive, contractStatusOf, effectiveStatusOf } from './price-sheets.repository.js';

const n = (v: unknown) => Number(v ?? 0);

export const approvalsRepository = {
  /** Hàng đợi duyệt: bảng giá PENDING, lọc theo loại dịch vụ, chờ lâu nhất trước. */
  async listPending(db: Executor, serviceTypes?: string[]) {
    let base = db
      .selectFrom('priceSheet as ps')
      .innerJoin('supplier as sup', 'sup.id', 'ps.supplierId')
      .innerJoin('priceContract as pc', 'pc.id', 'ps.priceContractId')
      .innerJoin('season as se', 'se.id', 'ps.seasonId')
      .where('ps.status', '=', 'PENDING');
    if (serviceTypes && serviceTypes.length > 0) base = base.where('ps.serviceType', 'in', serviceTypes);

    const rows = await base
      .selectAll('ps')
      .select([
        effectiveStatusOf('ps').as('effectiveStatus'),
        'sup.code as supplierCode',
        'sup.name as supplierName',
        'sup.countryId as supplierCountryId',
        'pc.contractNumber as contractCode',
        contractStatusOf('pc').as('contractStatus'),
        'se.name as seasonName',
        'se.startDate as seasonStartDate',
      ])
      .select((eb) =>
        eb
          .selectFrom('priceSheetCell as c')
          .leftJoin('marketSegment as segment', 'segment.id', 'c.marketSegmentId')
          // Ô nhà hàng để segment NULL (áp mọi thị trường) — inner join sẽ đếm thiếu chúng.
          .where((w) => w.or([w('c.marketSegmentId', 'is', null), w('segment.disabled', '=', false)]))
          .whereRef('c.priceSheetId', '=', 'ps.id')
          .where((w) => w.or([w('c.offerPrice', '>', 0), w('c.commonPrice', '>', 0)]))
          .where(cellItemActive, '=', true)
          .select(eb.fn.countAll<number>().as('n'))
          .as('filled'),
      )
      .orderBy('ps.submittedAt')
      .orderBy('ps.id')
      .execute();
    return rows.map((r) => ({ ...r, filled: n(r.filled) }));
  },

  findUser: (db: Executor, id: number) =>
    db
      .selectFrom('appUser')
      .select(['id', 'firstName', 'middleName', 'lastName'])
      .where('id', '=', id)
      .executeTakeFirst(),

  /** Vô hiệu hoá mọi giá đang dùng của HĐ x mùa trước khi ghi giá vừa duyệt (thay thế hoàn toàn). */
  deactivateServicePrices: (trx: Executor, priceContractId: number, seasonId: number) =>
    trx
      .updateTable('servicePrice')
      .set({ isActive: false })
      .where('priceContractId', '=', priceContractId)
      .where('seasonId', '=', seasonId)
      .where('isActive', '=', true)
      .execute(),

  materializeServicePrice: (trx: Executor, v: Insertable<DB['servicePrice']>) =>
    trx.insertInto('servicePrice').values(v).returningAll().executeTakeFirstOrThrow(),
};

export type ApprovalsRepository = typeof approvalsRepository;
