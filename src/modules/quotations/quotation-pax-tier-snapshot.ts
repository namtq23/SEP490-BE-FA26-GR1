import type { TierRow } from './pricing-engine/index.js';

/** Bảng giá bậc in cho khách: chỉ giá/khách theo phương án, bỏ lãi, cờ dưới sàn và ghi chú xe. */
export interface PaxTierPriceSnapshot {
  currency: string;
  options: { code: string; name: string }[];
  rows: {
    min: number;
    max: number;
    foc: number;
    cells: { code: string; price_per_person: number }[];
  }[];
}

export interface PaxTierSource {
  currencyCode: string;
  options: { code: string; name: string }[];
  tiers: TierRow[];
}

/**
 * Rút gọn kết quả `quotationPaxTiers()` thành payload chốt vào `export_snapshot.pax_tier_prices`.
 * Không chứa marginPct/belowFloor/notes/totalAmount — bản gửi khách không được lộ số nội bộ.
 */
export function paxTierPriceSnapshot(source: PaxTierSource): PaxTierPriceSnapshot {
  return {
    currency: source.currencyCode,
    options: source.options.map((o) => ({ code: o.code, name: o.name })),
    rows: source.tiers.map((t) => ({
      min: t.min,
      max: t.max,
      foc: t.foc,
      cells: t.cells.map((c) => ({ code: c.code, price_per_person: c.pricePerPerson })),
    })),
  };
}
