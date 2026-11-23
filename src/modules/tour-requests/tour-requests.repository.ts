import type { Executor } from '../../db/database.js';
import { offsetOf } from '../../shared/http/pagination.js';
import type { TourRequestInput, TourRequestQuery, TourRequestUpdate } from './tour-requests.schemas.js';

/** Yêu cầu kèm đối tác gửi + số tour đã lập từ yêu cầu (chặn xoá, mở nhanh tour mới nhất). */
const details = (db: Executor) =>
  db
    .selectFrom('tourRequest as r')
    .innerJoin('partnerAgent as p', 'p.id', 'r.partnerAgentId')
    .selectAll('r')
    .select(['p.code as partnerCode', 'p.name as partnerName'])
    .select((eb) => [
      eb
        .selectFrom('tour')
        .select((sub) => sub.fn.countAll<number>().as('n'))
        .whereRef('tour.tourRequestId', '=', 'r.id')
        .as('tourCount'),
      eb
        .selectFrom('tour')
        .select('tour.id')
        .whereRef('tour.tourRequestId', '=', 'r.id')
        .orderBy('tour.id', 'desc')
        .limit(1)
        .as('latestTourId'),
    ]);

export const tourRequestsRepository = {
  async list(db: Executor, query: TourRequestQuery) {
    let base = details(db);
    if (query.search) {
      const pattern = `%${query.search.replace(/[\\%_]/g, '\\$&')}%`;
      base = base.where((eb) =>
        eb.or([
          eb('r.requestCode', 'ilike', pattern),
          eb('p.code', 'ilike', pattern),
          eb('p.name', 'ilike', pattern),
        ]),
      );
    }
    if (query.partnerAgentId) base = base.where('r.partnerAgentId', '=', query.partnerAgentId);
    const [rows, count] = await Promise.all([
      base
        .orderBy('r.createdAt', 'desc')
        .orderBy('r.id', 'desc')
        .limit(query.pageSize)
        .offset(offsetOf(query))
        .execute(),
      base
        .clearSelect()
        .select((eb) => eb.fn.countAll<number>().as('n'))
        .executeTakeFirstOrThrow(),
    ]);
    return { rows: rows.map(normalize), total: Number(count.n) };
  },
  async get(db: Executor, id: number) {
    const row = await details(db).where('r.id', '=', id).executeTakeFirst();
    return row ? normalize(row) : undefined;
  },
  lock: (db: Executor, id: number) =>
    db.selectFrom('tourRequest').select('id').where('id', '=', id).forUpdate().executeTakeFirst(),
  codeOwner: (db: Executor, code: string) =>
    db
      .selectFrom('tourRequest')
      .select('id')
      .where('requestCode', '=', code)
      .executeTakeFirst(),
  partner: (db: Executor, id: number) =>
    db.selectFrom('partnerAgent').select('id').where('id', '=', id).executeTakeFirst(),
  create: (db: Executor, input: TourRequestInput) =>
    db.insertInto('tourRequest').values(input).returning('id').executeTakeFirstOrThrow(),
  update: (db: Executor, id: number, input: TourRequestUpdate) =>
    db.updateTable('tourRequest').set(input).where('id', '=', id).execute(),
  remove: (db: Executor, id: number) => db.deleteFrom('tourRequest').where('id', '=', id).execute(),
};
function normalize<
  T extends {
    adultCount: number | null;
    childCount: number | null;
    tourCount: number | null;
    latestTourId: number | null;
  },
>(row: T) {
  const adult = row.adultCount ?? 0;
  const child = row.childCount ?? 0;
  return {
    ...row,
    guestCount: Number(adult) + Number(child),
    tourCount: Number(row.tourCount ?? 0),
    latestTourId: row.latestTourId === null ? null : Number(row.latestTourId),
  };
}
export type TourRequestsRepository = typeof tourRequestsRepository;
