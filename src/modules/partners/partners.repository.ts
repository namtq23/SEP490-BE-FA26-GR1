import type { Executor } from '../../db/database.js';
import { offsetOf } from '../../shared/http/pagination.js';
import type { PartnerInput, PartnerQuery, PartnerUpdate } from './partners.schemas.js';

const details = (db: Executor) =>
  db
    .selectFrom('partnerAgent as p')
    .selectAll('p')
    .select((eb) => [
      eb
        .selectFrom('quotation as q')
        .select((sub) => sub.fn.countAll<number>().as('n'))
        .whereRef('q.partnerAgentId', '=', 'p.id')
        .as('quotationCount'),
      eb
        .selectFrom('tourRequest as r')
        .select((sub) => sub.fn.countAll<number>().as('n'))
        .whereRef('r.partnerAgentId', '=', 'p.id')
        .as('requestCount'),
      eb
        .selectFrom('partnerServiceRestriction as r')
        .select((sub) => sub.fn.countAll<number>().as('n'))
        .whereRef('r.partnerAgentId', '=', 'p.id')
        .as('restrictionCount'),
    ]);
export const partnersRepository = {
  async list(db: Executor, query: PartnerQuery) {
    let base = details(db);
    if (query.search) {
      const pattern = `%${query.search.replace(/[\\%_]/g, '\\$&')}%`;
      base = base.where((eb) =>
        eb.or([
          eb('p.code', 'ilike', pattern),
          eb('p.name', 'ilike', pattern),
          eb('p.contactName', 'ilike', pattern),
        ]),
      );
    }
    if (query.country) base = base.where('p.country', '=', query.country);
    const [rows, count] = await Promise.all([
      base.orderBy('p.name').orderBy('p.id').limit(query.pageSize).offset(offsetOf(query)).execute(),
      // Count the same filtered relation without the display subqueries/order/limit.
      base
        .clearSelect()
        .select((eb) => eb.fn.countAll<number>().as('n'))
        .executeTakeFirstOrThrow(),
    ]);
    return { rows: rows.map(normalize), total: Number(count.n) };
  },
  async get(db: Executor, id: number) {
    const row = await details(db).where('p.id', '=', id).executeTakeFirst();
    return row ? normalize(row) : undefined;
  },
  lock: (db: Executor, id: number) =>
    db.selectFrom('partnerAgent').select('id').where('id', '=', id).forUpdate().executeTakeFirst(),
  codeOwner: (db: Executor, code: string) =>
    db
      .selectFrom('partnerAgent')
      .select('id')
      .where((eb) => eb(eb.fn<string>('upper', ['code']), '=', code))
      .executeTakeFirst(),
  create: (db: Executor, input: PartnerInput) =>
    db.insertInto('partnerAgent').values(input).returning('id').executeTakeFirstOrThrow(),
  update: (db: Executor, id: number, input: PartnerUpdate) =>
    db.updateTable('partnerAgent').set(input).where('id', '=', id).execute(),
  remove: (db: Executor, id: number) => db.deleteFrom('partnerAgent').where('id', '=', id).execute(),
};
function normalize<
  T extends { quotationCount: number | null; requestCount: number | null; restrictionCount: number | null },
>(row: T) {
  return {
    ...row,
    quotationCount: Number(row.quotationCount ?? 0),
    requestCount: Number(row.requestCount ?? 0),
    restrictionCount: Number(row.restrictionCount ?? 0),
  };
}
export type PartnersRepository = typeof partnersRepository;
