import { sql } from 'kysely';
import type { Executor } from '../../db/database.js';
import { offsetOf } from '../../shared/http/pagination.js';
import type { OwnerFilter } from '../partners/partner-access.js';
import type { TourRequestInput, TourRequestQuery, TourRequestUpdate } from './tour-requests.schemas.js';

/** Yêu cầu kèm đối tác gửi + số tour đã lập từ yêu cầu (chặn xoá, mở nhanh tour mới nhất) + tỉnh của chuyến. */
const details = (db: Executor) =>
  db
    .selectFrom('tourRequest as r')
    .innerJoin('partnerAgent as p', 'p.id', 'r.partnerAgentId')
    .selectAll('r')
    .select(['p.code as partnerCode', 'p.name as partnerName', 'p.ownerUserId as partnerOwnerUserId'])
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
      eb
        .selectFrom('tourRequestArea as ra')
        .innerJoin('administrativeArea as a', 'a.id', 'ra.administrativeAreaId')
        .select(
          sql<{ id: number; name: string }[]>`COALESCE(
            jsonb_agg(jsonb_build_object('id', a.id, 'name', a.name) ORDER BY ra.id), '[]'::jsonb)`.as(
            'areas',
          ),
        )
        .whereRef('ra.tourRequestId', '=', 'r.id')
        .as('areas'),
    ]);

/** Cột của bảng tour_request (bỏ areaIds — lưu ở tour_request_area). */
function columns(input: TourRequestInput | TourRequestUpdate) {
  const { areaIds: _areaIds, extraction, ...rest } = input;
  return {
    ...rest,
    ...(extraction !== undefined && { extraction: extraction === null ? null : JSON.stringify(extraction) }),
  };
}

export const tourRequestsRepository = {
  async list(db: Executor, query: TourRequestQuery, owner?: OwnerFilter) {
    let base = details(db);
    if (owner === 'unassigned') base = base.where('p.ownerUserId', 'is', null);
    else if (owner !== undefined) base = base.where('p.ownerUserId', '=', owner);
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
    db.selectFrom('tourRequest').select('id').where('requestCode', '=', code).executeTakeFirst(),
  partner: (db: Executor, id: number) =>
    db.selectFrom('partnerAgent').select('id').where('id', '=', id).executeTakeFirst(),
  /** id tỉnh/thành có trong danh mục (để báo id không tồn tại). */
  async existingAreaIds(db: Executor, ids: number[]) {
    if (!ids.length) return [];
    const rows = await db.selectFrom('administrativeArea').select('id').where('id', 'in', ids).execute();
    return rows.map((r) => r.id);
  },
  starTier: (db: Executor, id: number) =>
    db.selectFrom('starTier').select('id').where('id', '=', id).executeTakeFirst(),
  marketSegment: (db: Executor, id: number) =>
    db.selectFrom('marketSegment').select('id').where('id', '=', id).executeTakeFirst(),
  create: (db: Executor, input: TourRequestInput & { requestCode: string }) =>
    db
      .insertInto('tourRequest')
      .values({ ...columns(input), partnerAgentId: input.partnerAgentId, requestCode: input.requestCode })
      .returning('id')
      .executeTakeFirstOrThrow(),
  setCode: (db: Executor, id: number, code: string) =>
    db.updateTable('tourRequest').set({ requestCode: code }).where('id', '=', id).execute(),
  /** Mọi lần sửa đều đổi updated_at — gợi ý chuyến đã lưu theo phiên bản cũ hết hiệu lực. */
  update: (db: Executor, id: number, input: TourRequestUpdate) =>
    db
      .updateTable('tourRequest')
      .set({ ...columns(input), updatedAt: sql`clock_timestamp()` })
      .where('id', '=', id)
      .execute(),
  /** Thay toàn bộ tỉnh của yêu cầu, giữ thứ tự gửi lên. */
  async replaceAreas(db: Executor, id: number, areaIds: number[]) {
    await db.deleteFrom('tourRequestArea').where('tourRequestId', '=', id).execute();
    const unique = [...new Set(areaIds)];
    if (unique.length)
      await db
        .insertInto('tourRequestArea')
        .values(unique.map((administrativeAreaId) => ({ tourRequestId: id, administrativeAreaId })))
        .execute();
  },
  remove: (db: Executor, id: number) => db.deleteFrom('tourRequest').where('id', '=', id).execute(),
};
function normalize<
  T extends {
    adultCount: number | null;
    childCount: number | null;
    tourCount: number | null;
    latestTourId: number | null;
    areas: { id: number; name: string }[] | null;
  },
>(row: T) {
  const adult = row.adultCount ?? 0;
  const child = row.childCount ?? 0;
  const areas = (row.areas ?? []).map((a) => ({ id: Number(a.id), name: a.name }));
  return {
    ...row,
    guestCount: Number(adult) + Number(child),
    tourCount: Number(row.tourCount ?? 0),
    latestTourId: row.latestTourId === null ? null : Number(row.latestTourId),
    areas,
    areaIds: areas.map((a) => a.id),
  };
}
export type TourRequestsRepository = typeof tourRequestsRepository;
