import type { Insertable, Updateable } from 'kysely';
import type { DB, Executor } from '../../db/database.js';
import { compact, hasKeys } from '../../shared/object.js';
import type { VisaExemptionListQuery } from './visa-exemptions.schemas.js';

const COLUMNS = [
  'e.id',
  'e.countryId',
  'e.administrativeAreaId',
  'a.name as administrativeAreaName',
  'e.nationalityCountryId',
  'n.name as nationalityCountryName',
  'e.documentType',
  'e.maxStayDays',
  'e.note',
  'e.disabled',
] as const;

const base = (db: Executor) =>
  db
    .selectFrom('visaExemption as e')
    .innerJoin('administrativeArea as a', 'a.id', 'e.administrativeAreaId')
    .leftJoin('country as n', 'n.id', 'e.nationalityCountryId')
    .select(COLUMNS);

export const visaExemptionsRepository = {
  list(db: Executor, q: VisaExemptionListQuery) {
    let query = base(db);
    if (q.nationalityCountryId)
      query = query.where((eb) =>
        eb.or([eb('e.nationalityCountryId', '=', q.nationalityCountryId!), eb('e.nationalityCountryId', 'is', null)]),
      );
    if (q.administrativeAreaId) query = query.where('e.administrativeAreaId', '=', q.administrativeAreaId);
    if (!q.includeDisabled) query = query.where('e.disabled', '=', false);
    return query.orderBy('a.name').orderBy('e.id').execute();
  },

  /** Miễn đang dùng cho một quốc tịch (riêng quốc tịch đó hoặc mọi quốc tịch) ở các khu vực của lịch trình. */
  activeFor: (db: Executor, nationalityCountryId: number, areaIds: number[]) =>
    base(db)
      .where('e.disabled', '=', false)
      .where((eb) =>
        eb.or([eb('e.nationalityCountryId', '=', nationalityCountryId), eb('e.nationalityCountryId', 'is', null)]),
      )
      .where('e.administrativeAreaId', 'in', areaIds)
      .orderBy('e.id')
      .execute(),

  find: (db: Executor, id: number) => base(db).where('e.id', '=', id).executeTakeFirst(),

  /** Khu vực + quốc gia nước đến (lấy theo khu vực). */
  findArea: (db: Executor, id: number) =>
    db.selectFrom('administrativeArea').select(['id', 'countryId']).where('id', '=', id).executeTakeFirst(),

  countryExists: async (db: Executor, id: number) =>
    !!(await db.selectFrom('country').select('id').where('id', '=', id).executeTakeFirst()),

  areasExist: async (db: Executor, ids: number[]) => {
    const rows = await db.selectFrom('administrativeArea').select('id').where('id', 'in', ids).execute();
    return rows.map((r) => r.id);
  },

  insert: (db: Executor, v: Insertable<DB['visaExemption']>) =>
    db.insertInto('visaExemption').values(v).returning('id').executeTakeFirstOrThrow(),

  async update(db: Executor, id: number, v: Updateable<DB['visaExemption']>) {
    const values = compact(v);
    if (hasKeys(values)) await db.updateTable('visaExemption').set(values).where('id', '=', id).execute();
  },

  async delete(db: Executor, id: number) {
    await db.deleteFrom('visaExemption').where('id', '=', id).execute();
  },
};

export type VisaExemptionsRepository = typeof visaExemptionsRepository;
