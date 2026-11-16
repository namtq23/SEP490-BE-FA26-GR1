import { sql } from 'kysely';
import type { Executor } from '../../db/database.js';

const updatedAt = sql<string>`to_char(d.updated_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"')`;
const asObject = (payload: unknown) => payload as Record<string, unknown>;

/** Nháp form báo giá: mỗi seller một nháp cho mỗi tour (khoá created_by + tour_id). */
export const quotationDraftsRepository = {
  async find(db: Executor, actorId: number, tourId: number) {
    const row = await db
      .selectFrom('quotationDraft as d')
      .select(['d.tourId', 'd.payload', updatedAt.as('updatedAt')])
      .where('d.createdBy', '=', actorId)
      .where('d.tourId', '=', tourId)
      .executeTakeFirst();
    return row && { ...row, payload: asObject(row.payload) };
  },
  async list(db: Executor, actorId: number) {
    const rows = await db
      .selectFrom('quotationDraft as d')
      .innerJoin('tour as t', 't.id', 'd.tourId')
      .select([
        'd.tourId',
        't.code as tourCode',
        't.name as tourName',
        't.durationDays',
        'd.payload',
        updatedAt.as('updatedAt'),
      ])
      .where('d.createdBy', '=', actorId)
      .orderBy('d.updatedAt', 'desc')
      .execute();
    return rows.map((r) => ({ ...r, payload: asObject(r.payload) }));
  },
  upsert: (db: Executor, actorId: number, tourId: number, payload: Record<string, unknown>) =>
    db
      .insertInto('quotationDraft')
      .values({ createdBy: actorId, tourId, payload: JSON.stringify(payload) })
      .onConflict((oc) =>
        oc.constraint('quotation_draft_owner_tour_key').doUpdateSet({
          payload: JSON.stringify(payload),
          updatedAt: sql`CURRENT_TIMESTAMP`,
        }),
      )
      .execute(),
  remove: (db: Executor, actorId: number, tourId: number) =>
    db.deleteFrom('quotationDraft').where('createdBy', '=', actorId).where('tourId', '=', tourId).execute(),
};
export type QuotationDraftsRepository = typeof quotationDraftsRepository;
