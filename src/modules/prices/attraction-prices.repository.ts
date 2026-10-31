import type { Executor } from '../../db/database.js';

/** Giá vé mua trực tiếp/công khai: không hợp đồng, không mùa/phân khúc. */
export const attractionPricesRepository = {
  lockSupplier: (db: Executor, id: number) =>
    db
      .selectFrom('supplier')
      .select(['id', 'serviceCategory', 'status'])
      .where('id', '=', id)
      .forUpdate()
      .executeTakeFirst(),
  supplier: (db: Executor, id: number) =>
    db.selectFrom('supplier').select(['id', 'serviceCategory']).where('id', '=', id).executeTakeFirst(),
  ticket: (db: Executor, id: number) =>
    db
      .selectFrom('ticketType as t')
      .innerJoin('attraction as a', 'a.id', 't.attractionId')
      .select(['t.id', 'a.supplierId'])
      .where('t.id', '=', id)
      .executeTakeFirst(),
  list: (db: Executor, supplierId: number) =>
    db
      .selectFrom('servicePrice as p')
      .innerJoin('ticketType as t', 't.id', 'p.ticketTypeId')
      .innerJoin('attraction as a', 'a.id', 't.attractionId')
      .where('a.supplierId', '=', supplierId)
      .where('p.priceContractId', 'is', null)
      .where('p.marketSegmentId', 'is', null)
      .where('p.seasonId', 'is', null)
      .selectAll('p')
      .orderBy('p.isActive', 'desc')
      .orderBy('p.validFrom', 'desc')
      .orderBy('p.id', 'desc')
      .execute(),
};
