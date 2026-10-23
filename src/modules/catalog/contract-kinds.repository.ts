import type { Insertable, Updateable } from 'kysely';
import type { DB, Executor } from '../../db/database.js';
import { compact, hasKeys } from '../../shared/object.js';

export const contractKindsRepository = {
  list: (db: Executor) =>
    db.selectFrom('contractKind').selectAll().orderBy('sortOrder', 'asc').execute(),
  find: (db: Executor, id: number) =>
    db.selectFrom('contractKind').selectAll().where('id', '=', id).executeTakeFirst(),
  findByCode: (db: Executor, code: string) =>
    db.selectFrom('contractKind').selectAll().where('code', '=', code).executeTakeFirst(),
  maxSortOrder: (db: Executor) =>
    db
      .selectFrom('contractKind')
      .select((eb) => eb.fn.max('sortOrder').as('maxSort'))
      .executeTakeFirst(),
  insert: (db: Executor, v: Insertable<DB['contractKind']>) =>
    db.insertInto('contractKind').values(v).returningAll().executeTakeFirstOrThrow(),
  update: (db: Executor, id: number, v: Updateable<DB['contractKind']>) => {
    const values = compact(v);
    if (!hasKeys(values))
      return db.selectFrom('contractKind').selectAll().where('id', '=', id).executeTakeFirst();
    return db.updateTable('contractKind').set(values).where('id', '=', id).returningAll().executeTakeFirst();
  },
  remove: (db: Executor, id: number) => db.deleteFrom('contractKind').where('id', '=', id).execute(),

  /** Số HĐ dùng từng mã loại — chặn xoá loại đang có dữ liệu. */
  countContractsByKind: (db: Executor) =>
    db
      .selectFrom('priceContract')
      .select(['kind', (eb) => eb.fn.countAll<number>().as('total')])
      .groupBy('kind')
      .execute(),
  /** Phụ lục cũng tham chiếu mã loại (phụ lục offer / phụ lục ưu đãi). */
  countAddendaByKind: (db: Executor) =>
    db
      .selectFrom('contractAddendum')
      .select(['kind', (eb) => eb.fn.countAll<number>().as('total')])
      .groupBy('kind')
      .execute(),
};

export type ContractKindsRepository = typeof contractKindsRepository;
