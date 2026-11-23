import type { Executor } from '../../db/database.js';
import { singleSupplementPerPax, type SupplementItem } from './pricing-engine/single-supplement.js';
import { loadPricing, type LoadedPricing } from './quotation-pricing-input.js';
import type { QuotationItemsRepository } from './quotation-items.repository.js';
import type { QuotationsRepository } from './quotations.repository.js';

export interface SingleSupplementState {
  /** Tự tính cho phương án đang chọn (hoặc cả báo giá nếu chưa có phương án). */
  auto: number;
  /** Sale đã nhập tay; null = dùng số tự tính. */
  manual: number | null;
  effective: number;
  /** LOCKED: báo giá đã gửi, số đã chốt lúc gửi. */
  source: 'AUTO' | 'MANUAL' | 'LOCKED';
  byOption: { optionId: number; code: string; isSelected: boolean; auto: number }[];
}

function supplementItems(loaded: LoadedPricing): SupplementItem[] {
  const currency = loaded.header.currencyCode;
  return loaded.items.map((row, i) => {
    const raw = row.singleSupplement === null ? null : Number(row.singleSupplement);
    // Ô giá cùng tiền báo giá thì không đổi; khác thì dùng tỷ giá đã lưu trên dòng.
    const rate =
      row.priceCurrencyCode === currency
        ? 1
        : row.conversionRate !== null && row.priceCurrencyCode === row.sourceCurrencyCode
          ? Number(row.conversionRate)
          : null;
    return {
      id: row.id,
      serviceCategory: row.serviceCategory,
      included: loaded.input.items[i]!.included,
      occurrenceCount: Number(row.occurrenceCount),
      perNight: raw === null || rate === null ? null : raw * rate,
    };
  });
}

/** Phụ thu phòng đơn của báo giá: số tự tính, số nhập tay và số áp dụng (GET /pricing). */
export async function singleSupplementState(
  db: Executor,
  repos: { quotations: QuotationsRepository; items: QuotationItemsRepository },
  quotationId: number,
  loaded?: LoadedPricing,
): Promise<SingleSupplementState> {
  const pricing = loaded ?? (await loadPricing(db, quotationId));
  const [options, mapping] = await Promise.all([
    repos.quotations.listOptionTotals(db, quotationId),
    repos.items.listOptionItems(db, quotationId),
  ]);
  const items = supplementItems(pricing);
  const markup = pricing.input.quotation.markupPercent;
  const idsOf = (optionId: number) =>
    new Set(mapping.filter((m) => m.quotationOptionId === optionId).map((m) => m.quotationItemId));
  const byOption = options.map((o) => ({
    optionId: o.quotationOptionId!,
    code: o.code!,
    isSelected: !!o.isSelected,
    auto: singleSupplementPerPax(items, idsOf(o.quotationOptionId!), markup),
  }));
  const selected = byOption.find((o) => o.isSelected);
  const auto = selected ? selected.auto : byOption.length ? 0 : singleSupplementPerPax(items, null, markup);
  const stored =
    pricing.header.singleRoomSupplement === null ? null : Number(pricing.header.singleRoomSupplement);
  if (pricing.sent) return { auto, manual: stored, effective: stored ?? auto, source: 'LOCKED', byOption };
  return {
    auto,
    manual: stored,
    effective: stored ?? auto,
    source: stored === null ? 'AUTO' : 'MANUAL',
    byOption,
  };
}
