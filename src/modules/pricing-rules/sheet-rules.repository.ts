import { sql } from 'kysely';
import type { Executor } from '../../db/database.js';

/** Truy vấn ngữ cảnh bảng giá cho `GET /price-sheets/:id/rules` (spec quy-tac-gia §6). */
export const sheetRulesRepository = {
  /** Bảng giá + mùa + khu vực NCC (quốc gia, hoặc vùng miền với bảng giá xe). Khoảng áp dụng = hiệu lực riêng của bảng, không có thì theo mùa. */
  findSheet: (db: Executor, id: number) =>
    db
      .selectFrom('priceSheet as ps')
      .innerJoin('season as s', 's.id', 'ps.seasonId')
      .innerJoin('supplier as sup', 'sup.id', 'ps.supplierId')
      .select([
        'ps.id',
        'ps.supplierId',
        'ps.serviceType',
        'ps.seasonId',
        'sup.countryId',
        'sup.vehicleRegionId',
        sql<string>`coalesce(ps.effective_from, s.start_date)`.as('periodFrom'),
        sql<string>`coalesce(ps.effective_to, s.end_date)`.as('periodTo'),
      ])
      .where('ps.id', '=', id)
      .executeTakeFirst(),

  /** Hạng sao của các KS thuộc NCC: khớp số sao + hạng tương đương (KS chưa ghi hạng = STANDARD). */
  hotelStarTierIds: async (db: Executor, supplierId: number) => {
    const rows = await db
      .selectFrom('hotel as h')
      .innerJoin('starTier as t', (j) =>
        j
          .onRef('t.stars', '=', 'h.starRating')
          .on(sql<boolean>`t.equivalent_tier = coalesce(h.equivalent_tier, 'STANDARD')`),
      )
      .select('t.id')
      .distinct()
      .where('h.supplierId', '=', supplierId)
      .execute();
    return rows.map((r) => r.id);
  },

  /**
   * Phân khúc có ít nhất một ô có giá (giá chung hoặc offer). Bảng giá nhà hàng không chia phân
   * khúc nên ô của nó có `market_segment_id` NULL — bỏ qua, điều kiện phân khúc coi như không khớp.
   */
  pricedSegmentIds: async (db: Executor, sheetId: number) => {
    const rows = await db
      .selectFrom('priceSheetCell')
      .select('marketSegmentId')
      .distinct()
      .where('marketSegmentId', 'is not', null)
      .where('priceSheetId', '=', sheetId)
      .where((eb) => eb.or([eb('commonPrice', 'is not', null), eb('offerPrice', 'is not', null)]))
      .orderBy('marketSegmentId')
      .execute();
    return rows.flatMap((r) => (r.marketSegmentId == null ? [] : [r.marketSegmentId]));
  },

  /** Quy tắc ứng viên: đang áp dụng, đúng loại dịch vụ, chung hoặc của NCC này, hiệu lực giao khoảng bảng giá. */
  candidateRuleIds: async (
    db: Executor,
    f: { category: string; supplierId: number; from: string; to: string },
  ) => {
    const rows = await db
      .selectFrom('pricingRule')
      .select('id')
      .where('status', '=', 'ACTIVE')
      .where(sql<boolean>`${f.category} = ANY(service_categories)`)
      .where((eb) => eb.or([eb('supplierId', 'is', null), eb('supplierId', '=', f.supplierId)]))
      .where('validFrom', '<=', f.to)
      .where('validTo', '>=', f.from)
      .execute();
    return rows.map((r) => r.id);
  },
};

export type SheetRulesRepository = typeof sheetRulesRepository;
