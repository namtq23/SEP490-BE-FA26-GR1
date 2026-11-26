import { sql, type ExpressionBuilder, type Insertable, type Updateable } from 'kysely';
import type { DB, Executor } from '../../db/database.js';
import { offsetOf } from '../../shared/http/pagination.js';
import { compact, hasKeys } from '../../shared/object.js';
import { withPrices } from './ticket-prices.repository.js';
import type { AttractionListQuery } from './attractions.schemas.js';

const n = (v: unknown) => Number(v ?? 0);
const today = sql<string>`CURRENT_DATE`;

/** Số loại vé + số giá đang dùng hôm nay của điểm `a` (subquery, không N+1). */
const attractionCounts = (eb: ExpressionBuilder<DB & { a: DB['attraction'] }, 'a'>) => [
  eb
    .selectFrom('ticketType as t')
    .whereRef('t.attractionId', '=', 'a.id')
    .select(eb.fn.countAll<number>().as('n'))
    .as('ticketTypeCount'),
  eb
    .selectFrom('servicePrice as p')
    .innerJoin('ticketType as t', 't.id', 'p.ticketTypeId')
    .whereRef('t.attractionId', '=', 'a.id')
    .where('p.isActive', '=', true)
    .where('p.validFrom', '<=', today)
    .where('p.validTo', '>=', today)
    .select(eb.fn.countAll<number>().as('n'))
    .as('activePriceCount'),
];

const ATTRACTION_COLUMNS = ['a.id', 'a.supplierId', 'a.name', 'a.address', 'a.status'] as const;
const TICKET_COLUMNS = [
  't.id',
  't.attractionId',
  't.name',
  't.visitorCategory',
  't.eligibilityConditions',
  't.isActive',
] as const;

const withCounts = <T extends { ticketTypeCount?: unknown; activePriceCount?: unknown }>(r: T) => ({
  ...r,
  ticketTypeCount: n(r.ticketTypeCount),
  activePriceCount: n(r.activePriceCount),
});

export const attractionsRepository = {
  async listBySupplier(db: Executor, supplierId: number) {
    const rows = await db
      .selectFrom('attraction as a')
      .select(ATTRACTION_COLUMNS)
      .select(attractionCounts)
      .where('a.supplierId', '=', supplierId)
      .orderBy('a.name')
      .orderBy('a.id')
      .execute();
    return rows.map(withCounts);
  },

  async search(db: Executor, q: AttractionListQuery) {
    let base = db.selectFrom('attraction as a').innerJoin('supplier as s', 's.id', 'a.supplierId');
    if (q.supplierId) base = base.where('a.supplierId', '=', q.supplierId);
    if (q.status !== 'ALL') base = base.where('a.status', '=', q.status);
    if (q.search) {
      const term = `%${q.search}%`;
      base = base.where((eb) => eb.or([eb('a.name', 'ilike', term), eb('s.name', 'ilike', term)]));
    }
    const [rows, count] = await Promise.all([
      base
        .select(ATTRACTION_COLUMNS)
        .select(['s.code as supplierCode', 's.name as supplierName'])
        .select(attractionCounts)
        .orderBy('s.name')
        .orderBy('a.name')
        .orderBy('a.id')
        .limit(q.pageSize)
        .offset(offsetOf(q))
        .execute(),
      base.select((eb) => eb.fn.countAll<number>().as('total')).executeTakeFirstOrThrow(),
    ]);
    return { rows: rows.map(withCounts), total: n(count.total) };
  },

  async findAttraction(db: Executor, id: number) {
    const row = await db
      .selectFrom('attraction as a')
      .select(ATTRACTION_COLUMNS)
      .select(attractionCounts)
      .where('a.id', '=', id)
      .executeTakeFirst();
    return row && withCounts(row);
  },

  findSupplier: (db: Executor, id: number) =>
    db
      .selectFrom('supplier')
      .select(['id', 'code', 'name', 'status'])
      .where('id', '=', id)
      .executeTakeFirstOrThrow(),

  insertAttraction: (db: Executor, v: Omit<Insertable<DB['attraction']>, 'supplierCategory'>) =>
    db.insertInto('attraction').values(v).returning('id').executeTakeFirstOrThrow(),

  async updateAttraction(db: Executor, id: number, v: Updateable<DB['attraction']>) {
    const values = compact(v);
    if (hasKeys(values)) await db.updateTable('attraction').set(values).where('id', '=', id).execute();
  },

  async countTickets(db: Executor, attractionId: number) {
    const row = await db
      .selectFrom('ticketType')
      .select((eb) => eb.fn.countAll<number>().as('n'))
      .where('attractionId', '=', attractionId)
      .executeTakeFirstOrThrow();
    return n(row.n);
  },

  async deleteAttraction(db: Executor, id: number) {
    await db.deleteFrom('attraction').where('id', '=', id).execute();
  },

  // ---------------- Loại vé ----------------
  async listTickets(db: Executor, attractionId: number) {
    const rows = await db
      .selectFrom('ticketType as t')
      .select(TICKET_COLUMNS)
      .where('t.attractionId', '=', attractionId)
      .orderBy('t.name')
      .orderBy('t.id')
      .execute();
    return withPrices(db, rows);
  },

  async findTicket(db: Executor, id: number) {
    const row = await db
      .selectFrom('ticketType as t')
      .innerJoin('attraction as a', 'a.id', 't.attractionId')
      .innerJoin('supplier as s', 's.id', 'a.supplierId')
      .select(TICKET_COLUMNS)
      .select(['a.name as attractionName', 'a.status as attractionStatus', 's.id as supplierId'])
      .select(['s.code as supplierCode', 's.name as supplierName'])
      .where('t.id', '=', id)
      .executeTakeFirst();
    if (!row) return undefined;
    const [withPrice] = await withPrices(db, [row]);
    return withPrice;
  },

  insertTicket: (db: Executor, v: Insertable<DB['ticketType']>) =>
    db.insertInto('ticketType').values(v).returning('id').executeTakeFirstOrThrow(),

  async updateTicket(db: Executor, id: number, v: Omit<Updateable<DB['ticketType']>, 'attractionId'>) {
    const values = compact(v);
    if (hasKeys(values)) await db.updateTable('ticketType').set(values).where('id', '=', id).execute();
  },

  async ticketUsage(db: Executor, id: number) {
    const count = (table: 'servicePrice' | 'tourItem') =>
      db
        .selectFrom(table)
        .select((eb) => eb.fn.countAll<number>().as('n'))
        .where('ticketTypeId', '=', id)
        .executeTakeFirstOrThrow();
    const [prices, items] = await Promise.all([count('servicePrice'), count('tourItem')]);
    return { servicePrices: n(prices.n), tourItems: n(items.n) };
  },

  async deleteTicket(db: Executor, id: number) {
    await db.deleteFrom('ticketType').where('id', '=', id).execute();
  },
};

export type AttractionsRepository = typeof attractionsRepository;
