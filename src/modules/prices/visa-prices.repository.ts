import type { Executor } from '../../db/database.js';

/** Giá visa trực tiếp: áp mọi thị trường, hợp đồng/mùa là tùy chọn (giống giá vé cảnh điểm). */
export const visaPricesRepository = {
  lockSupplier: (db: Executor, id: number) =>
    db
      .selectFrom('supplier')
      .select(['id', 'serviceCategory', 'status'])
      .where('id', '=', id)
      .forUpdate()
      .executeTakeFirst(),
  supplier: (db: Executor, id: number) =>
    db.selectFrom('supplier').select(['id', 'serviceCategory']).where('id', '=', id).executeTakeFirst(),
  visaService: (db: Executor, id: number) =>
    db.selectFrom('visaService').select(['id', 'supplierId']).where('id', '=', id).executeTakeFirst(),
  list: (db: Executor, supplierId: number) =>
    db
      .selectFrom('servicePrice as p')
      .innerJoin('visaService as v', 'v.id', 'p.visaServiceId')
      .where('v.supplierId', '=', supplierId)
      .where('p.marketSegmentId', 'is', null)
      .where('p.contractAddendumId', 'is', null)
      .selectAll('p')
      .orderBy('p.isActive', 'desc')
      .orderBy('p.validFrom', 'desc')
      .orderBy('p.id', 'desc')
      .execute(),
};
