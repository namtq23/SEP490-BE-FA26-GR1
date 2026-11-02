import type { Executor } from '../../db/database.js';

/** Giá vé áp mọi thị trường, hợp đồng/mùa là tùy chọn. */
export const attractionPricesRepository = {
  lockSupplier: (db: Executor, id: number) =>
    db
      .selectFrom('supplier')
      .select(['id', 'serviceCategory', 'status'])
      .where('id', '=', id)
      .forUpdate()
      .executeTakeFirst(),
  supplier: (db: Executor, id: number) =>
    db
      .selectFrom('supplier')
      .select(['id', 'serviceCategory', 'countryId'])
      .where('id', '=', id)
      .executeTakeFirst(),
  contract: (db: Executor, id: number) =>
    db
      .selectFrom('priceContract')
      .select(['id', 'supplierId', 'validFrom', 'validTo', 'negotiating'])
      .where('id', '=', id)
      .executeTakeFirst(),
  season: (db: Executor, id: number) =>
    db
      .selectFrom('season')
      .select(['id', 'startDate', 'endDate', 'disabled'])
      .where('id', '=', id)
      .executeTakeFirst(),
  overlappingSeasons: (db: Executor, from: string, to: string) =>
    db
      .selectFrom('season')
      .select('id')
      .where('disabled', '=', false)
      .where('startDate', '<=', to)
      .where('endDate', '>=', from)
      .execute(),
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
      .where('p.marketSegmentId', 'is', null)
      .where('p.contractAddendumId', 'is', null)
      .selectAll('p')
      .orderBy('p.isActive', 'desc')
      .orderBy('p.validFrom', 'desc')
      .orderBy('p.id', 'desc')
      .execute(),
};
