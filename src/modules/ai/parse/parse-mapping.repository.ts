import { sql } from 'kysely';
import type { Executor } from '../../../db/database.js';

const fold = (column: string) => sql`lower(bbk_travel.unaccent_immutable(${sql.ref(column)}))`;
const foldValue = (v: string) => sql`lower(bbk_travel.unaccent_immutable(${v}))`;

/** Map tên → id bằng SQL (spec BE-AIR §6.1): model không bao giờ chọn id. */
export const parseMappingRepository = {
  /** Tỉnh/thành cấp 1 của Việt Nam (34 tỉnh sau sáp nhập) — làm enum cho model. */
  provinces: (db: Executor) =>
    db
      .selectFrom('administrativeArea as a')
      .innerJoin('country as c', 'c.id', 'a.countryId')
      .select(['a.id', 'a.name'])
      .where('c.code', '=', 'VN')
      .where('a.parentId', 'is', null)
      .where('a.areaType', 'in', ['CITY', 'PROVINCE'])
      .orderBy('a.id')
      .execute(),

  partnerById: (db: Executor, id: number) =>
    db.selectFrom('partnerAgent').select(['id', 'code', 'name']).where('id', '=', id).executeTakeFirst(),

  /** Đối tác gần đúng theo tên/mã, không dấu, hai chiều (tên trong câu hoặc câu trong tên). */
  partnersByMention: (db: Executor, mention: string, limit = 5) =>
    db
      .selectFrom('partnerAgent')
      .select(['id', 'code', 'name'])
      .where((eb) =>
        eb.or([
          eb(fold('name'), 'like', sql`'%' || ${foldValue(mention)} || '%'`),
          eb(foldValue(mention), 'like', sql`'%' || ${fold('name')} || '%'`),
          eb(fold('code'), '=', foldValue(mention)),
        ]),
      )
      .orderBy(sql`abs(length(name) - length(${mention}))`)
      .orderBy('id')
      .limit(limit)
      .execute(),

  /** Phân khúc đang dùng có quốc gia này (ISO alpha-2), ưu tiên sort_order nhỏ. */
  segmentByCountry: (db: Executor, countryCode: string) =>
    db
      .selectFrom('marketSegment')
      .select(['id', 'name'])
      .where('disabled', '=', false)
      .where(sql<boolean>`countries @> ARRAY[${countryCode}]::varchar[]`)
      .orderBy('sortOrder')
      .orderBy('id')
      .executeTakeFirst(),

  /** Hạng sao theo số sao, ưu tiên hạng tiêu chuẩn. */
  starTierByStars: (db: Executor, stars: number) =>
    db
      .selectFrom('starTier')
      .select(['id', 'name'])
      .where('stars', '=', stars)
      .orderBy(sql`equivalent_tier = 'STANDARD'`, 'desc')
      .orderBy('id')
      .executeTakeFirst(),
};

export type ParseMappingRepository = typeof parseMappingRepository;
