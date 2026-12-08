import { sql } from 'kysely';
import type { Executor } from '../../../db/database.js';
export interface ReplacementResource {
  type: string;
  id: number;
  resourceId: number;
  name: string;
  areaId: number | null;
  stars: number | null;
  minimumGuests: number | null;
  mealType: string | null;
  score: number;
  tags: string[];
}
export const suggestionMarketRepository = {
  async items(db: Executor, tourId: number) {
    return db
      .selectFrom('tourDay as d')
      .innerJoin('tourItem as i', 'i.tourDayId', 'd.id')
      .leftJoin('roomType as rt', 'rt.id', 'i.roomTypeId')
      .leftJoin('hotel as h', 'h.id', 'rt.hotelId')
      .leftJoin('menuPackage as mp', 'mp.id', 'i.menuPackageId')
      .leftJoin('ticketType as tt', 'tt.id', 'i.ticketTypeId')
      .select([
        'd.dayNumber',
        'd.administrativeAreaId as areaId',
        'i.id as itemId',
        'i.serviceCategory',
        'i.meals',
        'i.roomTypeId',
        'i.menuPackageId',
        'i.ticketTypeId',
        'i.vehicleRouteId',
        'i.vehicleTypeId',
        'rt.hotelId',
        'h.starRating as hotelStars',
        'mp.restaurantId',
        'mp.mealType',
        'tt.attractionId',
      ])
      .where('d.tourId', '=', tourId)
      .execute();
  },
  async replacements(
    db: Executor,
    marketSegmentId: number,
    type: string,
    areaId: number,
    score: number,
    guests: number,
    requiredTag: string | null = null,
  ): Promise<ReplacementResource[]> {
    const { rows } = await sql<ReplacementResource>`WITH resources AS (
      SELECT 'HOTEL' type,h.id,rt.id resource_id,h.name,s.administrative_area_id area_id,h.star_rating stars,NULL::int minimum_guests,NULL::text meal_type FROM room_type rt JOIN hotel h ON h.id=rt.hotel_id JOIN supplier s ON s.id=h.supplier_id WHERE rt.is_active AND s.status='ACTIVE'
      UNION ALL SELECT 'RESTAURANT',r.id,mp.id,r.name,s.administrative_area_id,NULL,mp.minimum_guests,mp.meal_type FROM menu_package mp JOIN restaurant r ON r.id=mp.restaurant_id JOIN supplier s ON s.id=r.supplier_id WHERE mp.is_active AND r.status='ACTIVE' AND s.status='ACTIVE'
      UNION ALL SELECT 'ATTRACTION',a.id,tt.id,a.name,s.administrative_area_id,NULL,NULL,NULL FROM ticket_type tt JOIN attraction a ON a.id=tt.attraction_id JOIN supplier s ON s.id=a.supplier_id WHERE tt.is_active AND a.status='ACTIVE' AND s.status='ACTIVE'
    ), prefs AS (SELECT target_type,target_id,avg(score) score FROM market_preference_stat WHERE market_segment_id=${marketSegmentId} AND confidence<>'WEAK' GROUP BY target_type,target_id),
    -- §7.4: no data in this market -> all-market prior x 0.5, otherwise neutral 0.
    priors AS (SELECT target_type,target_id,avg(score)*0.5 score FROM market_preference_stat WHERE market_segment_id IS NULL GROUP BY target_type,target_id)
    SELECT r.*,coalesce(p.score,g.score,0)::float score,ARRAY(SELECT tag FROM service_tag t WHERE t.status='CONFIRMED' AND ((t.target_type=r.type AND t.target_id=r.id) OR (r.type='RESTAURANT' AND t.target_type='MENU_PACKAGE' AND t.target_id=r.resource_id))) tags
    FROM resources r LEFT JOIN prefs p ON p.target_type=r.type AND p.target_id=r.id LEFT JOIN priors g ON g.target_type=r.type AND g.target_id=r.id WHERE r.type=${type} AND r.area_id=${areaId} AND coalesce(p.score,g.score,0)>${score} AND (r.minimum_guests IS NULL OR r.minimum_guests<=${guests})
      AND (${requiredTag}::text IS NULL OR EXISTS(SELECT 1 FROM service_tag t WHERE t.status='CONFIRMED' AND t.tag=${requiredTag}::text AND ((t.target_type=r.type AND t.target_id=r.id) OR (r.type='RESTAURANT' AND t.target_type='MENU_PACKAGE' AND t.target_id=r.resource_id)))) ORDER BY coalesce(p.score,g.score,0) DESC,r.resource_id LIMIT 12`.execute(
      db,
    );
    return rows.map((r) => ({
      ...r,
      id: Number(r.id),
      resourceId: Number(r.resourceId),
      score: Number(r.score),
    }));
  },
};
