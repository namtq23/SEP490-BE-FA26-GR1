import type { DB, Executor } from '../../db/database.js';
import type { Insertable } from 'kysely';

const COLUMNS = [
  'a.id',
  'a.countryId',
  'c.name as countryName',
  'a.code',
  'a.name',
  'a.areaType',
] as const;

const base = (db: Executor) =>
  db.selectFrom('administrativeArea as a').innerJoin('country as c', 'c.id', 'a.countryId').select(COLUMNS);

export const administrativeAreasRepository = {
  list(db: Executor, countryId?: number) {
    let q = base(db).where('a.code', 'not like', 'DEMO-%');
    if (countryId) q = q.where('a.countryId', '=', countryId);
    return q.orderBy('c.name').orderBy('a.name').orderBy('a.id').execute();
  },
  find: (db: Executor, id: number) => base(db).where('a.id', '=', id).executeTakeFirst(),
  findByCode: (db: Executor, countryId: number, code: string) =>
    db
      .selectFrom('administrativeArea')
      .select('id')
      .where('countryId', '=', countryId)
      .where('code', '=', code)
      .executeTakeFirst(),
  countryExists: async (db: Executor, id: number) =>
    !!(await db.selectFrom('country').select('id').where('id', '=', id).executeTakeFirst()),
  insert: (db: Executor, v: Insertable<DB['administrativeArea']>) =>
    db.insertInto('administrativeArea').values(v).returning('id').executeTakeFirstOrThrow(),
  async usage(db: Executor, id: number) {
    const count = (table: 'visaExemption' | 'address' | 'administrativeArea' | 'supplier', column: string) =>
      db
        .selectFrom(table)
        .select((eb) => eb.fn.countAll<number>().as('n'))
        .where(column as never, '=', id as never)
        .executeTakeFirstOrThrow()
        .then((r) => Number(r.n));
    const [exemptions, addresses, children, suppliers] = await Promise.all([
      count('visaExemption', 'administrativeAreaId'),
      count('address', 'administrativeAreaId'),
      count('administrativeArea', 'parentId'),
      count('supplier', 'administrativeAreaId'),
    ]);
    return { exemptions, addresses, children, suppliers };
  },
  async rename(db: Executor, id: number, name: string) {
    await db.updateTable('administrativeArea').set({ name }).where('id', '=', id).execute();
  },
  async remove(db: Executor, id: number) {
    await db.deleteFrom('administrativeArea').where('id', '=', id).execute();
  },
};

export type AdministrativeAreasRepository = typeof administrativeAreasRepository;
