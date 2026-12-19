import { sql, type Insertable } from 'kysely';
import type { Executor } from '../../../db/database.js';
import type { FeedbackOpinion } from '../../../db/generated/db.js';
import { programSourceId } from '../../quotations/quotation-program.js';
import { rootCode } from '../../tours/tour-code.js';

export const opinionsRepository = {
  quotation: (db: Executor, id: number) =>
    db
      .selectFrom('quotation as q')
      .innerJoin('tour as t', 't.id', 'q.tourId')
      .select(['q.id', 'q.tourId', 'q.marketSegmentId', 'q.createdBy', 't.code', 't.name'])
      .where('q.id', '=', id)
      .where('q.deletedAt', 'is', null)
      .executeTakeFirst(),
  feedback: (db: Executor, quotationId: number) =>
    db
      .selectFrom('quotationFeedback')
      .selectAll()
      .where('quotationId', '=', quotationId)
      .orderBy('id')
      .execute(),
  ratings: (db: Executor, feedbackIds: number[]) =>
    feedbackIds.length
      ? db.selectFrom('quotationFeedbackScore').selectAll().where('feedbackId', 'in', feedbackIds).execute()
      : Promise.resolve([]),
  markets: (db: Executor) =>
    db
      .selectFrom('marketSegment')
      .select(['id', 'name', 'countries'])
      .where('disabled', '=', false)
      .orderBy('sortOrder')
      .orderBy('id')
      .execute(),
  countries: (db: Executor) => db.selectFrom('country').select(['code', 'name']).execute(),
  async lineage(db: Executor, code: string) {
    const templateTourId = programSourceId(code);
    if (!templateTourId) return { templateTourId: null, rootTourId: null };
    const template = await db
      .selectFrom('tour')
      .select(['id', 'code'])
      .where('id', '=', templateTourId)
      .executeTakeFirst();
    if (!template) return { templateTourId: null, rootTourId: null };
    const root = await db
      .selectFrom('tour')
      .select('id')
      .where('code', '=', rootCode(template.code))
      .executeTakeFirst();
    return { templateTourId: template.id, rootTourId: root?.id ?? template.id };
  },
  contextItems: (db: Executor, tourId: number) =>
    db
      .selectFrom('tourDay as d')
      .leftJoin('tourItem as i', 'i.tourDayId', 'd.id')
      .leftJoin('roomType as rt', 'rt.id', 'i.roomTypeId')
      .leftJoin('hotel as h', 'h.id', 'rt.hotelId')
      .leftJoin('menuPackage as m', 'm.id', 'i.menuPackageId')
      .leftJoin('restaurant as r', 'r.id', 'm.restaurantId')
      .leftJoin('ticketType as tt', 'tt.id', 'i.ticketTypeId')
      .leftJoin('attraction as a', 'a.id', 'tt.attractionId')
      .leftJoin('vehicleRoute as v', 'v.id', 'i.vehicleRouteId')
      .select([
        'd.id as dayId',
        'd.dayNumber',
        'd.title as dayTitle',
        'h.id as hotelId',
        'h.name as hotelName',
        'r.id as restaurantId',
        'r.name as restaurantName',
        'a.id as attractionId',
        'a.name as attractionName',
        'v.id as vehicleRouteId',
        'v.name as vehicleName',
        'i.meals',
      ])
      .where('d.tourId', '=', tourId)
      .orderBy('d.dayNumber')
      .orderBy('i.itemOrder')
      .execute(),
  updateMarket: (
    db: Executor,
    feedbackId: number,
    countryCode: string | null,
    marketSegmentId: number | null,
  ) =>
    db
      .updateTable('quotationFeedback')
      .set({ countryCode, marketSegmentId })
      .where('id', '=', feedbackId)
      .execute(),
  async replaceAutomatic(db: Executor, quotationId: number, rows: Insertable<FeedbackOpinion>[]) {
    // Human reviews are immutable under re-extraction. Do not recreate an AUTO duplicate of a reviewed key.
    const reviewed = await db
      .selectFrom('feedbackOpinion')
      .select(['feedbackId', 'origin', 'aspect', 'targetType', 'targetId'])
      .where('quotationId', '=', quotationId)
      .where('reviewStatus', '!=', 'AUTO')
      .execute();
    const key = (r: {
      feedbackId: number;
      origin: string;
      aspect: string;
      targetType: string;
      targetId?: number | null;
    }) => `${r.feedbackId}/${r.origin}/${r.aspect}/${r.targetType}/${r.targetId ?? ''}`;
    const keep = new Set(reviewed.map(key));
    await db
      .deleteFrom('feedbackOpinion')
      .where('quotationId', '=', quotationId)
      .where('reviewStatus', '=', 'AUTO')
      .execute();
    const insert = rows.filter((r) => !keep.has(key(r)));
    for (let offset = 0; offset < insert.length; offset += 500)
      await db
        .insertInto('feedbackOpinion')
        .values(insert.slice(offset, offset + 500))
        .execute();
  },
  list: (db: Executor, quotationId: number) =>
    db
      .selectFrom('feedbackOpinion')
      .selectAll()
      .where('quotationId', '=', quotationId)
      .orderBy('id')
      .execute(),
  find: (db: Executor, id: number) =>
    db.selectFrom('feedbackOpinion').selectAll().where('id', '=', id).executeTakeFirst(),
  review: (
    db: Executor,
    id: number,
    row: {
      reviewStatus?: string;
      aspect?: string;
      polarity?: number;
      isMixed?: boolean;
      targetType?: string;
      targetId?: number;
      reviewedBy: number;
      reviewedAt: Date;
    },
  ) =>
    db.updateTable('feedbackOpinion').set(row).where('id', '=', id).returningAll().executeTakeFirstOrThrow(),
  findMany: (db: Executor, ids: number[]) =>
    db.selectFrom('feedbackOpinion').select(['id', 'quotationId']).where('id', 'in', ids).execute(),
  reviewMany: (
    db: Executor,
    ids: number[],
    row: { reviewStatus: string; aspect?: string; reviewedBy: number; reviewedAt: Date },
  ) => db.updateTable('feedbackOpinion').set(row).where('id', 'in', ids).returning('id').execute(),
  pending: async (db: Executor, quotationId: number) =>
    !!(await db
      .selectFrom('aiIndexJob')
      .select('id')
      .where('sourceType', '=', 'FEEDBACK_OPINION')
      .where('sourceId', '=', quotationId)
      .where('status', 'in', ['PENDING', 'RUNNING'])
      .executeTakeFirst()),
  async queue(db: Executor, sourceType: 'FEEDBACK_OPINION' | 'SERVICE_TAG', sourceId: number) {
    return db
      .insertInto('aiIndexJob')
      .values({ sourceType, sourceId, action: 'UPSERT' })
      .onConflict((oc) =>
        oc
          .columns(['sourceType', 'sourceId'])
          .where('status', '=', 'PENDING')
          .doUpdateSet({ action: 'UPSERT' }),
      )
      .returning('id')
      .executeTakeFirstOrThrow();
  },
  async claim(db: Executor, limit = 10) {
    return db
      .updateTable('aiIndexJob')
      .set({ status: 'RUNNING', attempts: sql`attempts + 1` })
      .where('id', 'in', (eb) =>
        eb
          .selectFrom('aiIndexJob')
          .select('id')
          .where('status', '=', 'PENDING')
          .where('sourceType', 'in', ['FEEDBACK_OPINION', 'SERVICE_TAG'])
          .orderBy('id')
          .limit(limit)
          .forUpdate()
          .skipLocked(),
      )
      .returning(['id', 'sourceId', 'sourceType'])
      .execute();
  },
  reextractIds: async (db: Executor, filter: { quotationIds?: number[]; since?: string; all?: boolean }) => {
    let q = db.selectFrom('quotationFeedback').select('quotationId').distinct();
    if (filter.quotationIds?.length) q = q.where('quotationId', 'in', filter.quotationIds);
    if (filter.since) q = q.where('importedAt', '>=', new Date(filter.since));
    return (await q.execute()).map((r) => r.quotationId);
  },
};
