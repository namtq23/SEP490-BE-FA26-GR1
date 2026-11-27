import type { Executor } from '../../db/database.js';
import { exchangeRatesRepository } from '../catalog/exchange-rates.repository.js';
import { vnToday } from '../catalog/exchange-rates.service.js';

export const tourPriceEstimateRepository = {
  /** Phân khúc đang dùng + biên markup (markup_min là markup mặc định khi ước tính — BE-AIR#7). */
  segment: (db: Executor, id: number) =>
    db
      .selectFrom('marketSegment')
      .select(['id', 'markupMin', 'markupMax'])
      .where('id', '=', id)
      .where('disabled', '=', false)
      .executeTakeFirst(),

  /** Tỷ giá VND/USD của kỳ Tổng quản cấu hình chứa hôm nay (giờ VN); chưa có → không ước tính được giá. */
  async latestUsdRate(db: Executor): Promise<number | null> {
    const row = await exchangeRatesRepository.forDate(db, vnToday());
    return row ? Number(row.rate) : null;
  },
};

export type TourPriceEstimateRepository = typeof tourPriceEstimateRepository;
