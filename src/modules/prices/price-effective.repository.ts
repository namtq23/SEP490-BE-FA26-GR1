import { sql } from 'kysely';
import type { Executor } from '../../db/database.js';

/** Dữ liệu một ô Kho giá cần để dựng "dòng giả định" cho engine giá (cùng cách suy ra như dòng báo giá thật). */
export const priceEffectiveRepository = {
  findForPricing: (db: Executor, ids: number[], categories: string[] | null) => {
    let q = db
      .selectFrom('vPriceRepository as p')
      .innerJoin('supplier as sup', 'sup.id', 'p.supplierId')
      .leftJoin('roomType as rt', 'rt.id', 'p.roomTypeId')
      .leftJoin('hotel as h', 'h.id', 'rt.hotelId')
      .where('p.id', 'in', ids)
      // Cùng bộ lọc với searchRepository: ô theo phân khúc ngừng dùng không còn trong Kho giá.
      .where((eb) =>
        eb.or([
          eb('p.marketSegmentId', 'is', null),
          eb.exists(
            eb
              .selectFrom('marketSegment as ms')
              .select('ms.id')
              .whereRef('ms.id', '=', 'p.marketSegmentId')
              .where('ms.disabled', '=', false),
          ),
        ]),
      );
    if (categories) q = q.where('p.serviceCategory', 'in', categories);
    return q
      .select([
        'p.id',
        'p.serviceCategory',
        'p.currencyCode',
        'p.netPrice',
        'p.focPaidQuantity',
        'p.focFreeQuantity',
        'sup.id as supplierId',
      ])
      .select(
        sql<number | null>`case when p.service_category = 'TRANSPORT'
          then sup.vehicle_region_id else sup.country_id end`.as('regionId'),
      )
      .select(
        sql<number[]>`coalesce((select array_agg(st.id) from bbk_travel.star_tier st
          where h.id is not null and st.stars = h.star_rating
            and st.equivalent_tier = coalesce(h.equivalent_tier, 'STANDARD')), '{}')`.as('starTierIds'),
      )
      .execute();
  },
};
