import { sql } from 'kysely';
import type { Insertable, Updateable } from 'kysely';
import type { Executor } from '../../db/database.js';
import type { InternalVisaRate } from '../../db/generated/db.js';
const query = (db: Executor) =>
  db
    .selectFrom('internalVisaRate as v')
    .innerJoin('appUser as creator', 'creator.id', 'v.createdBy')
    .leftJoin('appUser as reviewer', 'reviewer.id', 'v.approvedBy')
    .selectAll('v')
    .select([
      sql<string>`concat_ws(' ',creator.last_name,creator.middle_name,creator.first_name)`.as(
        'createdByName',
      ),
      sql<string>`concat_ws(' ',reviewer.last_name,reviewer.middle_name,reviewer.first_name)`.as(
        'approvedByName',
      ),
    ]);
export const internalVisaRatesRepository = {
  manager: (db: Executor, actor: number) =>
    db
      .selectFrom('userRole as ur')
      .innerJoin('role as r', 'r.id', 'ur.roleId')
      .select('ur.userId')
      .where('ur.userId', '=', actor)
      .where('r.code', 'in', ['QUAN_LY', 'TONG_QUAN'])
      .executeTakeFirst(),
  list: (db: Executor, actor: number, manager: boolean) => {
    let q = query(db);
    if (!manager)
      q = q.where((eb) => eb.or([eb('v.createdBy', '=', actor), eb('v.status', '=', 'APPROVED')]));
    return q.orderBy('v.id', 'desc').execute();
  },
  find: (db: Executor, id: number) => query(db).where('v.id', '=', id).executeTakeFirst(),
  lock: (db: Executor, id: number) =>
    db.selectFrom('internalVisaRate').selectAll().where('id', '=', id).forUpdate().executeTakeFirst(),
  create: (db: Executor, input: Insertable<InternalVisaRate>) =>
    db.insertInto('internalVisaRate').values(input).returning('id').executeTakeFirstOrThrow(),
  update: (db: Executor, id: number, input: Updateable<InternalVisaRate>) =>
    db
      .updateTable('internalVisaRate')
      .set({ ...input, revision: sql`revision+1` })
      .where('id', '=', id)
      .execute(),
  event: (db: Executor, rateId: number, actorId: number, event: string, note: string) =>
    db.insertInto('internalVisaRateEvent').values({ rateId, actorId, event, note }).execute(),
  events: (db: Executor, id: number) =>
    db
      .selectFrom('internalVisaRateEvent as e')
      .innerJoin('appUser as u', 'u.id', 'e.actorId')
      .selectAll('e')
      .select(sql<string>`concat_ws(' ',u.last_name,u.middle_name,u.first_name)`.as('actorName'))
      .where('e.rateId', '=', id)
      .orderBy('e.id', 'desc')
      .execute(),
};
