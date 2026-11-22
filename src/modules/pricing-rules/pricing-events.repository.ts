import type { Executor } from '../../db/database.js';

export const pricingEventsRepository = {
  list: (db: Executor, includeDisabled: boolean) => {
    let q = db.selectFrom('pricingEvent').select(['id', 'code', 'name', 'disabled']);
    if (!includeDisabled) q = q.where('disabled', '=', false);
    return q.orderBy('name').execute();
  },
  find: (db: Executor, id: number) =>
    db
      .selectFrom('pricingEvent')
      .select(['id', 'code', 'name', 'disabled'])
      .where('id', '=', id)
      .executeTakeFirst(),
  findByCode: (db: Executor, code: string) =>
    db.selectFrom('pricingEvent').select('id').where('code', '=', code).executeTakeFirst(),
  ranges: (db: Executor, eventIds: number[]) =>
    eventIds.length === 0
      ? Promise.resolve([])
      : db
          .selectFrom('pricingEventRange')
          .select(['eventId', 'dateFrom', 'dateTo'])
          .where('eventId', 'in', eventIds)
          .orderBy('dateFrom')
          .execute(),
  insert: (db: Executor, v: { code: string; name: string }) =>
    db.insertInto('pricingEvent').values(v).returning('id').executeTakeFirstOrThrow(),
  update: async (db: Executor, id: number, v: { name?: string; disabled?: boolean }) => {
    if (Object.keys(v).length) await db.updateTable('pricingEvent').set(v).where('id', '=', id).execute();
  },
  replaceRanges: async (db: Executor, eventId: number, ranges: { from: string; to: string }[]) => {
    await db.deleteFrom('pricingEventRange').where('eventId', '=', eventId).execute();
    await db
      .insertInto('pricingEventRange')
      .values(ranges.map((r) => ({ eventId, dateFrom: r.from, dateTo: r.to })))
      .execute();
  },
};

export type PricingEventsRepository = typeof pricingEventsRepository;
