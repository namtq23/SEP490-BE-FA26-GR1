import { sql, type Insertable } from 'kysely';
import type { Executor } from '../../../db/database.js';
import type { MarketPreferenceStat } from '../../../db/generated/db.js';
import type { PreferenceOpinion, FitEntity } from './preferences.js';
export const preferencesRepository = {
  async inputs(db: Executor) {
    await sql`SELECT pg_advisory_xact_lock(756003)`.execute(db);
    const opinions = await db
      .selectFrom('feedbackOpinion as o')
      .innerJoin('quotationFeedback as f', 'f.id', 'o.feedbackId')
      .select([
        'o.feedbackId',
        'o.quotationId',
        'o.marketSegmentId',
        'o.targetType',
        'o.targetId',
        'o.rootTourId',
        'o.aspect',
        'o.polarity',
        'o.intensity',
        'o.weight',
        'o.reviewStatus',
        'o.controllable',
        'f.importedAt',
      ])
      .where('o.targetId', 'is not', null)
      .execute();
    const responses = await db
      .selectFrom('quotationFeedback')
      .select(['id', 'quotationId', 'marketSegmentId'])
      .execute();
    const params = await db
      .selectFrom('reference')
      .select(['code', 'value'])
      .where('code', 'like', 'AIT_%')
      .execute();
    return {
      opinions: opinions.map((o) => ({
        ...o,
        targetId: o.targetType === 'TOUR' ? (o.rootTourId ?? o.targetId!) : o.targetId!,
        at: new Date(o.importedAt),
      })) as PreferenceOpinion[],
      responses,
      params,
    };
  },
  async replace(db: Executor, rows: Insertable<MarketPreferenceStat>[]) {
    await db.deleteFrom('marketPreferenceStat').execute();
    for (let offset = 0; offset < rows.length; offset += 200)
      await db
        .insertInto('marketPreferenceStat')
        .values(rows.slice(offset, offset + 200))
        .execute();
  },
  /** Incremental refresh (§7.7): replace only the stats of the given (target_type, target_id) keys. */
  async replaceTargets(
    db: Executor,
    targets: { type: string; id: number }[],
    rows: Insertable<MarketPreferenceStat>[],
  ) {
    if (!targets.length) return;
    for (const t of targets)
      await db
        .deleteFrom('marketPreferenceStat')
        .where('targetType', '=', t.type)
        .where('targetId', '=', t.id)
        .execute();
    for (let offset = 0; offset < rows.length; offset += 200)
      await db
        .insertInto('marketPreferenceStat')
        .values(rows.slice(offset, offset + 200))
        .execute();
  },
  async quotationTour(db: Executor, quotationId: number) {
    return (
      await db.selectFrom('quotation').select('tourId').where('id', '=', quotationId).executeTakeFirst()
    )?.tourId;
  },
  /** NUMERIC and BIGINT[] come back from pg as strings; normalise so IDs compare with feedback IDs. */
  async stats(db: Executor) {
    const rows = await db.selectFrom('marketPreferenceStat').selectAll().execute();
    return rows.map((r) => ({
      ...r,
      marketSegmentId: r.marketSegmentId === null ? null : Number(r.marketSegmentId),
      targetId: Number(r.targetId),
      groupCount: Number(r.groupCount),
      effectiveN: Number(r.effectiveN),
      mean: Number(r.mean),
      score: Number(r.score),
      topFeedbackIds: (r.topFeedbackIds as unknown[]).map(Number),
    }));
  },
  async riskThreshold(db: Executor) {
    return (
      (
        await db
          .selectFrom('reference')
          .select('value')
          .where('code', '=', 'AIT_RISK_THRESHOLD')
          .executeTakeFirst()
      )?.value ?? -0.3
    );
  },
  async rootTour(db: Executor, tourId: number) {
    const tour = await db
      .selectFrom('tour')
      .select(['id', 'code', 'name'])
      .where('id', '=', tourId)
      .executeTakeFirst();
    if (!tour) return null;
    const source = /^QG-(\d+)-/.exec(tour.code);
    const template = source
      ? await db
          .selectFrom('tour')
          .select(['id', 'code', 'name'])
          .where('id', '=', Number(source[1]))
          .executeTakeFirst()
      : tour;
    const code = (template ?? tour).code.replace(/-BS\d+$/, '');
    const root = await db
      .selectFrom('tour')
      .select(['id', 'code', 'name'])
      .where('code', '=', code)
      .executeTakeFirst();
    return { tour, rootTourId: root?.id ?? template?.id ?? tour.id };
  },
  async entities(db: Executor, tourId: number): Promise<FitEntity[]> {
    const { rows } = await sql<FitEntity>`
      SELECT x.type,x.id,max(x.name) name,sum(x.weight)::float weight,array_agg(DISTINCT x.day_number) AS "dayNumbers" FROM (
      SELECT 'HOTEL' type,h.id,h.name,1 weight,d.day_number FROM bbk_travel.tour_day d JOIN bbk_travel.tour_item i ON i.tour_day_id=d.id JOIN bbk_travel.room_type r ON r.id=i.room_type_id JOIN bbk_travel.hotel h ON h.id=r.hotel_id WHERE d.tour_id=${tourId}
      UNION ALL SELECT 'RESTAURANT',r.id,r.name,GREATEST(cardinality(i.meals),1),d.day_number FROM bbk_travel.tour_day d JOIN bbk_travel.tour_item i ON i.tour_day_id=d.id JOIN bbk_travel.menu_package m ON m.id=i.menu_package_id JOIN bbk_travel.restaurant r ON r.id=m.restaurant_id WHERE d.tour_id=${tourId}
      UNION ALL SELECT 'ATTRACTION',a.id,a.name,1,d.day_number FROM bbk_travel.tour_day d JOIN bbk_travel.tour_item i ON i.tour_day_id=d.id JOIN bbk_travel.ticket_type tt ON tt.id=i.ticket_type_id JOIN bbk_travel.attraction a ON a.id=tt.attraction_id WHERE d.tour_id=${tourId}
      UNION ALL SELECT 'VEHICLE_ROUTE',v.id,v.name,1,d.day_number FROM bbk_travel.tour_day d JOIN bbk_travel.tour_item i ON i.tour_day_id=d.id JOIN bbk_travel.vehicle_route v ON v.id=i.vehicle_route_id WHERE d.tour_id=${tourId}
      ) x GROUP BY x.type,x.id`.execute(db);
    return rows.map((r) => ({
      ...r,
      id: Number(r.id),
      weight: Number(r.weight),
      dayNumbers: r.dayNumbers?.map(Number),
    }));
  },
  async markets(db: Executor) {
    return db.selectFrom('marketSegment').select(['id', 'name']).where('disabled', '=', false).execute();
  },
  async evidence(db: Executor, feedbackIds: number[]) {
    if (!feedbackIds.length) return [];
    return db
      .selectFrom('feedbackOpinion as o')
      .innerJoin('quotationFeedback as f', 'f.id', 'o.feedbackId')
      .innerJoin('quotation as q', 'q.id', 'o.quotationId')
      .select([
        'o.feedbackId',
        'o.quotationId',
        'o.quote',
        'o.quoteVi',
        'o.targetType',
        'o.targetId',
        'o.rootTourId',
        'o.aspect',
        'f.respondentName',
        'q.quotationNumber',
        'f.importedAt as at',
      ])
      .where('o.feedbackId', 'in', feedbackIds)
      .where('o.reviewStatus', '!=', 'REJECTED')
      .where('o.quote', 'is not', null)
      .execute();
  },
  async targetNames(db: Executor, type: string, ids: number[]) {
    if (!ids.length) return [];
    const tables: Record<string, 'hotel' | 'restaurant' | 'attraction' | 'vehicleRoute' | 'tour'> = {
      HOTEL: 'hotel',
      RESTAURANT: 'restaurant',
      ATTRACTION: 'attraction',
      VEHICLE_ROUTE: 'vehicleRoute',
      TOUR: 'tour',
    };
    const table = tables[type];
    return table ? db.selectFrom(table).select(['id', 'name']).where('id', 'in', ids).execute() : [];
  },
  async areaTargets(db: Executor, areaId: number) {
    const { rows } = await sql<{
      type: string;
      id: number;
    }>`SELECT DISTINCT x.type,x.id FROM bbk_travel.tour_day d JOIN bbk_travel.tour_item i ON i.tour_day_id=d.id LEFT JOIN bbk_travel.room_type rt ON rt.id=i.room_type_id LEFT JOIN bbk_travel.menu_package m ON m.id=i.menu_package_id LEFT JOIN bbk_travel.ticket_type tt ON tt.id=i.ticket_type_id CROSS JOIN LATERAL (VALUES ('HOTEL',rt.hotel_id),('RESTAURANT',m.restaurant_id),('ATTRACTION',tt.attraction_id),('VEHICLE_ROUTE',i.vehicle_route_id),('TOUR',d.tour_id)) x(type,id) WHERE d.administrative_area_id=${areaId} AND x.id IS NOT NULL`.execute(
      db,
    );
    return rows;
  },
};
