import type { Insertable, Updateable } from 'kysely';
import type { DB, Executor } from '../../db/database.js';
import { compact, hasKeys } from '../../shared/object.js';

export const visaTypesRepository = {
  /** Danh sách kèm số dịch vụ visa đang dùng từng loại. */
  list: (db: Executor) =>
    db
      .selectFrom('visaType as t')
      .leftJoin('visaService as s', 's.visaTypeId', 't.id')
      .select(['t.id', 't.code', 't.name', 't.description'])
      .select((eb) => eb.fn.count<number>('s.id').as('usageCount'))
      .groupBy('t.id')
      .orderBy('t.name')
      .orderBy('t.id')
      .execute(),
  find: (db: Executor, id: number) =>
    db.selectFrom('visaType').selectAll().where('id', '=', id).executeTakeFirst(),
  findByCode: (db: Executor, code: string) =>
    db.selectFrom('visaType').select(['id', 'code']).where('code', '=', code).executeTakeFirst(),
  usageCount: async (db: Executor, id: number) => {
    const row = await db
      .selectFrom('visaService')
      .select((eb) => eb.fn.countAll<number>().as('n'))
      .where('visaTypeId', '=', id)
      .executeTakeFirstOrThrow();
    return Number(row.n);
  },
  insert: (db: Executor, v: Insertable<DB['visaType']>) =>
    db.insertInto('visaType').values(v).returning('id').executeTakeFirstOrThrow(),
  async update(db: Executor, id: number, v: Updateable<DB['visaType']>) {
    const values = compact(v);
    if (hasKeys(values)) await db.updateTable('visaType').set(values).where('id', '=', id).execute();
  },
  async remove(db: Executor, id: number) {
    await db.deleteFrom('visaType').where('id', '=', id).execute();
  },
};

export type VisaTypesRepository = typeof visaTypesRepository;
