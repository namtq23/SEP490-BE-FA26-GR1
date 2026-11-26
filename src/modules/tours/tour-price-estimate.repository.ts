import type { Executor } from '../../db/database.js';

export const tourPriceEstimateRepository = {
  /** Phân khúc đang dùng + biên markup (markup_min là markup mặc định khi ước tính — BE-AIR#7). */
  segment: (db: Executor, id: number) =>
    db
      .selectFrom('marketSegment')
      .select(['id', 'markupMin', 'markupMax'])
      .where('id', '=', id)
      .where('disabled', '=', false)
      .executeTakeFirst(),

  /**
   * Tỷ giá VND/USD dùng gần nhất trên báo giá (hệ thống chưa có bảng tỷ giá riêng). Không có → không ước
   * tính được (spec BE-AIR endpoints §3: estimateError "thiếu tỷ giá").
   */
  async latestUsdRate(db: Executor): Promise<number | null> {
    const row = await db
      .selectFrom('quotation')
      .select('exchangeRate')
      .where('currencyCode', '=', 'USD')
      .where('exchangeRateBaseCurrency', '=', 'VND')
      .where('exchangeRate', '>', 0)
      .orderBy('createdAt', 'desc')
      .orderBy('id', 'desc')
      .limit(1)
      .executeTakeFirst();
    return row ? Number(row.exchangeRate) : null;
  },
};

export type TourPriceEstimateRepository = typeof tourPriceEstimateRepository;
