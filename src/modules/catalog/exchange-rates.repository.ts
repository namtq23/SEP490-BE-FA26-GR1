import { sql } from 'kysely';
import type { Executor } from '../../db/database.js';

const columns = ['e.id', 'e.rate', 'e.validFrom', 'e.validTo', 'e.note', 'e.updatedAt'] as const;

const base = (db: Executor) =>
  db
    .selectFrom('exchangeRatePeriod as e')
    .leftJoin('appUser as u', 'u.id', 'e.updatedBy')
    .select(columns)
    .select(sql<string | null>`concat_ws(' ', u.last_name, u.middle_name, u.first_name)`.as('updatedByName'));

export interface ExchangeRateRow {
  rate: number;
  validFrom: string;
  validTo: string;
  note: string | null;
}

export const exchangeRatesRepository = {
  list: (db: Executor) => base(db).orderBy('e.validFrom', 'desc').execute(),
  find: (db: Executor, id: number) => base(db).where('e.id', '=', id).executeTakeFirst(),
  /** Kỳ chứa ngày `date` (các kỳ không chồng nhau nên có tối đa một). */
  forDate: (db: Executor, date: string) =>
    base(db).where('e.validFrom', '<=', date).where('e.validTo', '>=', date).executeTakeFirst(),
  /** Kỳ khác chồng lên khoảng [from, to] — báo lỗi rõ trước khi ràng buộc EXCLUDE của DB chặn. */
  overlapping: (db: Executor, from: string, to: string, exceptId?: number) => {
    let q = base(db).where('e.validFrom', '<=', to).where('e.validTo', '>=', from);
    if (exceptId !== undefined) q = q.where('e.id', '<>', exceptId);
    return q.orderBy('e.validFrom').executeTakeFirst();
  },
  insert: (db: Executor, row: ExchangeRateRow & { updatedBy: number }) =>
    db.insertInto('exchangeRatePeriod').values(row).returning('id').executeTakeFirstOrThrow(),
  update: (db: Executor, id: number, row: Partial<ExchangeRateRow> & { updatedBy: number }) =>
    db
      .updateTable('exchangeRatePeriod')
      .set({ ...row, updatedAt: new Date() })
      .where('id', '=', id)
      .execute(),
  remove: (db: Executor, id: number) => db.deleteFrom('exchangeRatePeriod').where('id', '=', id).execute(),
};

export type ExchangeRatesRepository = typeof exchangeRatesRepository;
