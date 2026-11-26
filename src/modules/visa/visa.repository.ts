import { sql, type Insertable, type Updateable } from 'kysely';
import type { DB, Executor } from '../../db/database.js';
import { offsetOf } from '../../shared/http/pagination.js';
import { compact, hasKeys } from '../../shared/object.js';
import type { VisaServiceListQuery } from './visa.schemas.js';

const n = (v: unknown) => Number(v ?? 0);

const SERVICE_COLUMNS = [
  'v.id',
  'v.supplierId',
  'v.visaTypeId',
  'vt.code as visaTypeCode',
  'vt.name as visaTypeName',
  'v.name',
  'v.country',
  'v.countryId',
  'c.name as countryName',
  'v.airportCode',
  'v.serviceTier',
  'v.processNotes',
  'v.serviceLevel',
  'v.serviceLocation',
  'v.processingDays',
  'v.isActive',
] as const;

const services = (db: Executor) =>
  db
    .selectFrom('visaService as v')
    .innerJoin('visaType as vt', 'vt.id', 'v.visaTypeId')
    .leftJoin('country as c', 'c.id', 'v.countryId');

export const visaRepository = {
  /** Danh mục loại visa (chỉ đọc — CRUD thuộc BE-CAT-41). */
  listVisaTypes: (db: Executor) =>
    db.selectFrom('visaType').select(['id', 'code', 'name', 'description']).orderBy('name').execute(),

  countryExists: async (db: Executor, id: number) =>
    !!(await db.selectFrom('country').select('id').where('id', '=', id).executeTakeFirst()),

  visaTypeExists: async (db: Executor, id: number) =>
    !!(await db.selectFrom('visaType').select('id').where('id', '=', id).executeTakeFirst()),

  listBySupplier: (db: Executor, supplierId: number) =>
    services(db)
      .select(SERVICE_COLUMNS)
      .where('v.supplierId', '=', supplierId)
      .orderBy('v.name')
      .orderBy('v.id')
      .execute(),

  async search(db: Executor, q: VisaServiceListQuery) {
    let base = services(db).innerJoin('supplier as s', 's.id', 'v.supplierId');
    if (q.supplierId) base = base.where('v.supplierId', '=', q.supplierId);
    if (q.visaTypeId) base = base.where('v.visaTypeId', '=', q.visaTypeId);
    if (q.country) base = base.where('v.country', 'ilike', `%${q.country}%`);
    if (q.countryId) base = base.where('v.countryId', '=', q.countryId);
    if (q.airportCode) base = base.where('v.airportCode', 'ilike', q.airportCode);
    if (q.serviceTier) base = base.where('v.serviceTier', '=', q.serviceTier);
    if (q.search) base = base.where('v.name', 'ilike', `%${q.search}%`);
    if (q.supplierStatus) base = base.where('s.status', '=', q.supplierStatus);
    const [rows, count] = await Promise.all([
      base
        .select(SERVICE_COLUMNS)
        .select(['s.code as supplierCode', 's.name as supplierName', 's.status as supplierStatus'])
        .orderBy('v.name')
        .orderBy('v.id')
        .limit(q.pageSize)
        .offset(offsetOf(q))
        .execute(),
      base.select((eb) => eb.fn.countAll<number>().as('total')).executeTakeFirstOrThrow(),
    ]);
    return { rows, total: n(count.total) };
  },

  find: (db: Executor, id: number) =>
    services(db).select(SERVICE_COLUMNS).where('v.id', '=', id).executeTakeFirst(),

  findSupplier: (db: Executor, id: number) =>
    db
      .selectFrom('supplier')
      .select(['id', 'code', 'name', 'status'])
      .where('id', '=', id)
      .executeTakeFirstOrThrow(),

  async activePriceCount(db: Executor, id: number) {
    const row = await db
      .selectFrom('servicePrice')
      .select((eb) => eb.fn.countAll<number>().as('n'))
      .where('visaServiceId', '=', id)
      .where('isActive', '=', true)
      .where('validFrom', '<=', sql<string>`CURRENT_DATE`)
      .where('validTo', '>=', sql<string>`CURRENT_DATE`)
      .executeTakeFirstOrThrow();
    return n(row.n);
  },

  recordCountsByStatus: (db: Executor, id: number) =>
    db
      .selectFrom('visaRecord')
      .select(['status', (eb) => eb.fn.countAll<number>().as('n')])
      .where('visaServiceId', '=', id)
      .groupBy('status')
      .execute(),

  insert: (db: Executor, v: Omit<Insertable<DB['visaService']>, 'supplierCategory'>) =>
    db.insertInto('visaService').values(v).returning('id').executeTakeFirstOrThrow(),

  async update(
    db: Executor,
    id: number,
    v: Omit<Updateable<DB['visaService']>, 'supplierId' | 'supplierCategory'>,
  ) {
    const values = compact(v);
    if (hasKeys(values)) await db.updateTable('visaService').set(values).where('id', '=', id).execute();
  },

  async usage(db: Executor, id: number) {
    const count = (table: 'servicePrice' | 'tourItem' | 'visaRecord') =>
      db
        .selectFrom(table)
        .select((eb) => eb.fn.countAll<number>().as('n'))
        .where('visaServiceId', '=', id)
        .executeTakeFirstOrThrow();
    const [prices, items, records] = await Promise.all([
      count('servicePrice'),
      count('tourItem'),
      count('visaRecord'),
    ]);
    return { servicePriceCount: n(prices.n), tourItemCount: n(items.n), visaRecordCount: n(records.n) };
  },

  async delete(db: Executor, id: number) {
    await db.deleteFrom('visaService').where('id', '=', id).execute();
  },
};

export type VisaRepository = typeof visaRepository;
