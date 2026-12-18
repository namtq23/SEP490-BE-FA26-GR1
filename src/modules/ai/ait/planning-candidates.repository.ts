import { sql } from 'kysely';
import type { Executor } from '../../../db/database.js';
import { addTourDays } from '../../tours/tour-quotation.service.js';
import type { PlanCandidate, PlanKind } from './planning.types.js';
import { preferDietaryDining } from './planning-dietary.js';
import { capCandidates } from './planning-candidates-cap.js';

type Row = Omit<PlanCandidate, 'ref' | 'tags' | 'suggestedTags' | 'prefScore' | 'popularity' | 'validDays'>;
const targetTypes = {
  ACCOMMODATION: 'HOTEL',
  DINING: 'RESTAURANT',
  ATTRACTION: 'ATTRACTION',
  TRANSPORT: 'VEHICLE_ROUTE',
};
export const planningCandidatesRepository = {
  async list(
    db: Executor,
    areas: number[],
    startDate: string,
    days: number,
    market: number,
    stars: number | null,
    guests: number,
    /** Nhãn ăn kiêng của yêu cầu: nhà hàng có nhãn được ưu tiên giữ trong danh sách gửi mô hình. */
    dietary: string[] = [],
  ) {
    if (!areas.length) return [];
    const { rows } = await sql<Row>`
      WITH resources AS (
        SELECT 'ACCOMMODATION' AS kind, rt.id, h.id AS target_id, h.name || ' · ' || rt.name AS name,
          ARRAY[h.name,h.name_en,h.name_zh] AS aliases, s.administrative_area_id AS area_id,
          h.star_rating AS stars, NULL::numeric AS hours, NULL::text AS origin, NULL::text AS destination,
          NULL::bigint AS vehicle_type_id, NULL::integer AS minimum_guests, NULL::text AS cuisine
        FROM room_type rt JOIN hotel h ON h.id=rt.hotel_id JOIN supplier s ON s.id=h.supplier_id
        WHERE rt.is_active AND s.status='ACTIVE' AND s.administrative_area_id=ANY(${areas}::bigint[])
          AND (${stars}::numeric IS NULL OR h.star_rating IS NULL OR abs(h.star_rating-${stars}::numeric)<=1)
        UNION ALL
        SELECT 'DINING', mp.id, r.id, r.name || ' · ' || mp.name, ARRAY[r.name,r.name_en,r.name_zh],
          s.administrative_area_id, NULL, NULL, NULL, NULL, NULL, mp.minimum_guests, r.cuisine_type
        FROM menu_package mp JOIN restaurant r ON r.id=mp.restaurant_id JOIN supplier s ON s.id=r.supplier_id
        WHERE mp.is_active AND r.status='ACTIVE' AND s.status='ACTIVE' AND s.administrative_area_id=ANY(${areas}::bigint[])
          AND (mp.minimum_guests IS NULL OR mp.minimum_guests<=${guests})
        UNION ALL
        SELECT 'ATTRACTION', tt.id, a.id, a.name || ' · ' || tt.name, ARRAY[a.name,a.name_en,a.name_zh],
          s.administrative_area_id, NULL, NULL, NULL, NULL, NULL, NULL, NULL
        FROM ticket_type tt JOIN attraction a ON a.id=tt.attraction_id JOIN supplier s ON s.id=a.supplier_id
        WHERE tt.is_active AND a.status='ACTIVE' AND s.status='ACTIVE' AND s.administrative_area_id=ANY(${areas}::bigint[])
        UNION ALL
        SELECT 'TRANSPORT', vr.id, vr.id, vr.name, ARRAY[vr.name,vr.name_en,vr.name_zh],
          NULL, NULL, vr.standard_hours, vr.origin, vr.destination, vt.id, NULL, NULL
        FROM vehicle_route vr JOIN supplier s ON s.id=vr.supplier_id
        LEFT JOIN vehicle_type vt ON vt.seat_capacity>=${guests}
        WHERE vr.is_active AND s.status='ACTIVE'
          AND EXISTS(SELECT 1 FROM administrative_area aa WHERE aa.id=ANY(${areas}::bigint[])
            AND (vr.origin ILIKE '%' || aa.name || '%' OR vr.destination ILIKE '%' || aa.name || '%'))
      ) SELECT * FROM resources
      -- Cùng tuyến: loại xe nhỏ nhất đủ chỗ đứng trước (capCandidates giữ dòng đầu của mỗi tuyến).
      ORDER BY kind,area_id,id,(SELECT seat_capacity FROM vehicle_type v WHERE v.id=resources.vehicle_type_id),vehicle_type_id
      LIMIT 400
    `.execute(db);
    const tags = await sql<{ targetType: string; targetId: number; tag: string; status: string }>`
      SELECT target_type,target_id,tag,status FROM service_tag WHERE status IN ('CONFIRMED','SUGGESTED')
    `.execute(db);
    const prefs = await sql<{ targetType: string; targetId: number; prefScore: number }>`
      SELECT target_type,target_id,avg(score) AS pref_score FROM market_preference_stat
      WHERE market_segment_id=${market} AND confidence<>'WEAK' GROUP BY target_type,target_id
    `.execute(db);
    const windows = rows.length
      ? await db
          .selectFrom('vPriceRepository')
          .select([
            'serviceCategory',
            'roomTypeId',
            'menuPackageId',
            'ticketTypeId',
            'vehicleRouteId',
            'vehicleTypeId',
            'marketSegmentId',
            'contractAddendumId',
            'validFrom',
            'validTo',
          ])
          .where('validFrom', '<=', addTourDays(startDate, days - 1))
          .where('validTo', '>=', startDate)
          .where((eb) => eb.or([eb('marketSegmentId', '=', market), eb('marketSegmentId', 'is', null)]))
          .where((eb) =>
            eb.or([
              eb(
                'roomTypeId',
                'in',
                rows
                  .filter((r) => r.kind === 'ACCOMMODATION')
                  .map((r) => r.id)
                  .concat([-1]),
              ),
              eb(
                'menuPackageId',
                'in',
                rows
                  .filter((r) => r.kind === 'DINING')
                  .map((r) => r.id)
                  .concat([-1]),
              ),
              eb(
                'ticketTypeId',
                'in',
                rows
                  .filter((r) => r.kind === 'ATTRACTION')
                  .map((r) => r.id)
                  .concat([-1]),
              ),
              eb(
                'vehicleRouteId',
                'in',
                rows
                  .filter((r) => r.kind === 'TRANSPORT')
                  .map((r) => r.id)
                  .concat([-1]),
              ),
            ]),
          )
          .execute()
      : [];
    const candidates: PlanCandidate[] = [];
    for (const r of rows) {
      const kind = r.kind as PlanKind;
      const prices = windows.filter(
        (p) =>
          p.serviceCategory === kind &&
          (kind === 'ACCOMMODATION'
            ? p.roomTypeId === r.id
            : kind === 'DINING'
              ? p.menuPackageId === r.id
              : kind === 'ATTRACTION'
                ? p.ticketTypeId === r.id && p.marketSegmentId === null && p.contractAddendumId === null
                : p.vehicleRouteId === r.id && p.vehicleTypeId === r.vehicleTypeId),
      );
      const validDays: number[] = [];
      for (let day = 1; day <= days; day++) {
        const date = addTourDays(startDate, day - 1);
        if (
          prices.some(
            (p) => p.validFrom !== null && p.validTo !== null && p.validFrom <= date && p.validTo >= date,
          )
        )
          validDays.push(day);
      }
      if (!validDays.length) continue;
      const type = targetTypes[kind];
      const matches = tags.rows.filter(
        (t) =>
          (t.targetType === type && t.targetId === r.targetId) ||
          (kind === 'DINING' && t.targetType === 'MENU_PACKAGE' && t.targetId === r.id),
      );
      candidates.push({
        ...r,
        kind,
        aliases: r.aliases.filter(Boolean),
        validDays,
        ref: '',
        tags: matches.filter((t) => t.status === 'CONFIRMED').map((t) => t.tag),
        suggestedTags: matches.filter((t) => t.status === 'SUGGESTED').map((t) => t.tag),
        prefScore: Number(
          prefs.rows.find((p) => p.targetType === type && p.targetId === r.targetId)?.prefScore ?? 0,
        ),
        popularity: 0,
      });
    }
    const areaNames = await sql<{ name: string }>`
      SELECT name FROM administrative_area WHERE id=ANY(${areas}::bigint[])
    `.execute(db);
    // CONFIRMED dietary tag first, SUGGESTED next (soft only, §9.7/Q6), then market preference.
    const dietRank = (c: PlanCandidate) =>
      dietary.some((t) => c.tags.includes(t)) ? 2 : dietary.some((t) => c.suggestedTags.includes(t)) ? 1 : 0;
    return capCandidates(
      preferDietaryDining(candidates, dietary).sort(
        (a, b) => dietRank(b) - dietRank(a) || b.prefScore - a.prefScore || a.id - b.id,
      ),
      areaNames.rows.map((r) => r.name),
    ).map((c, i) => ({
        ...c,
        ref: `${{ ACCOMMODATION: 'H', DINING: 'R', ATTRACTION: 'A', TRANSPORT: 'V' }[c.kind]}${i + 1}`,
      }));
  },
  /** STRONG negative PACE evidence for this market (any target) lowers pace thresholds. */
  paceSensitive: async (db: Executor, marketSegmentId: number) =>
    !!(await db
      .selectFrom('marketPreferenceStat')
      .select('targetId')
      .where('marketSegmentId', '=', marketSegmentId)
      .where('aspect', '=', 'PACE')
      .where('confidence', '=', 'STRONG')
      .where('score', '<=', -0.3)
      .executeTakeFirst()),
  /** Theo thứ tự Sale nhập (id tăng dần, xem tourRequestsRepository.replaceAreas). */
  requestAreaIds: async (db: Executor, requestId: number) =>
    (
      await db
        .selectFrom('tourRequestArea')
        .select('administrativeAreaId')
        .where('tourRequestId', '=', requestId)
        .orderBy('id')
        .execute()
    ).map((r) => Number(r.administrativeAreaId)),
  parameters: (db: Executor) =>
    db
      .selectFrom('reference')
      .select(['code', 'value'])
      .where('code', 'in', ['AIT_MAX_DRIVE_HOURS', 'AIT_MAX_ATTRACTIONS_PER_DAY'])
      .execute(),
};
