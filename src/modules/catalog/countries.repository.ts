import type { Executor } from '../../db/database.js';
import { offsetOf } from '../../shared/http/pagination.js';
import type { CountryListQuery } from './countries.schemas.js';

export const countriesRepository = {
  /** Khu vực đã thêm + số NCC đang dùng. `codes` = mã khớp tên tiếng Anh (lọc thêm ở service). */
  async list(db: Executor, q: CountryListQuery, codes: string[] = []) {
    let base = db.selectFrom('country');
    if (q.search) {
      const term = `%${q.search}%`;
      base = base.where((eb) =>
        eb.or([
          eb('country.code', 'ilike', term),
          eb('country.name', 'ilike', term),
          ...(codes.length ? [eb('country.code', 'in', codes)] : []),
        ]),
      );
    }
    const [rows, count] = await Promise.all([
      base
        .select((eb) => [
          'country.id',
          'country.code',
          'country.name',
          eb
            .selectFrom('supplier')
            .whereRef('supplier.countryId', '=', 'country.id')
            .select(eb.fn.countAll<number>().as('n'))
            .as('supplierCount'),
        ])
        .orderBy('country.name')
        .limit(q.pageSize)
        .offset(offsetOf(q))
        .execute(),
      base.select((eb) => eb.fn.countAll<number>().as('total')).executeTakeFirstOrThrow(),
    ]);
    return {
      rows: rows.map((r) => ({ ...r, supplierCount: Number(r.supplierCount ?? 0) })),
      total: count.total,
    };
  },

  findById: (db: Executor, id: number) =>
    db.selectFrom('country').select(['id', 'code', 'name']).where('id', '=', id).executeTakeFirst(),

  listIdsByCode: async (db: Executor) =>
    new Map((await db.selectFrom('country').select(['id', 'code']).execute()).map((r) => [r.code, r.id])),

  listCodes: async (db: Executor) =>
    (await db.selectFrom('country').select('code').execute()).map((r) => r.code),

  findByCode: (db: Executor, code: string) =>
    db.selectFrom('country').select(['id', 'code', 'name']).where('code', '=', code).executeTakeFirst(),

  insert: (db: Executor, v: { code: string; name: string }) =>
    db.insertInto('country').values(v).returning(['id', 'code', 'name']).executeTakeFirstOrThrow(),

  update: (db: Executor, id: number, name: string) =>
    db
      .updateTable('country')
      .set({ name })
      .where('id', '=', id)
      .returning(['id', 'code', 'name'])
      .executeTakeFirst(),

  remove: (db: Executor, id: number) => db.deleteFrom('country').where('id', '=', id).execute(),

  /** Chỗ đang tham chiếu quốc gia: NCC, tỉnh/thành, địa chỉ. */
  async usage(db: Executor, id: number) {
    const count = (table: 'supplier' | 'administrativeArea' | 'address') =>
      db
        .selectFrom(table)
        .select((eb) => eb.fn.countAll<number>().as('n'))
        .where('countryId', '=', id)
        .executeTakeFirstOrThrow()
        .then((r) => Number(r.n));
    const [suppliers, areas, addresses] = await Promise.all([
      count('supplier'),
      count('administrativeArea'),
      count('address'),
    ]);
    return { suppliers, areas, addresses };
  },
};

export type CountriesRepository = typeof countriesRepository;
