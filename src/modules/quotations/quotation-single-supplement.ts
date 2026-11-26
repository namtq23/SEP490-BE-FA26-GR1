import type { Executor } from '../../db/database.js';
import { loadPricing, type LoadedPricing } from './quotation-pricing-input.js';
import type { QuotationItemsRepository } from './quotation-items.repository.js';
import type { QuotationsRepository } from './quotations.repository.js';

export interface SingleSupplementState {
  /**
   * E1-06 / Q05 (quyết định 26/11/2026): tổng phụ thu phòng đơn của các dòng lưu trú thuộc phương án đang
   * chọn (hoặc cả báo giá nếu chưa có phương án) = Σ số phòng đơn × số đêm × (NET × (1 + markup chung)).
   * Đã cộng vào tổng báo giá; chỉ để hiển thị tổng.
   */
  auto: number;
  /** Không còn nhập tay ở cấp báo giá (phụ thu nhập theo từng dòng lưu trú): luôn null khi còn sửa được. */
  manual: number | null;
  effective: number;
  /** LOCKED: báo giá đã gửi, số đã chốt lúc gửi. */
  source: 'AUTO' | 'MANUAL' | 'LOCKED';
  byOption: { optionId: number; code: string; isSelected: boolean; auto: number }[];
}

const round2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;

/** Tổng phụ thu phòng đơn (thành tiền bán đã lưu) của các dòng đang áp dụng; `memberIds` null = mọi dòng. */
function totalOf(loaded: LoadedPricing, memberIds: ReadonlySet<number> | null): number {
  return round2(
    loaded.items
      .filter((row) => row.isApplied && (memberIds === null || memberIds.has(row.id)))
      .reduce((sum, row) => sum + Number(row.singleSupplementTotal ?? 0), 0),
  );
}

/** Phụ thu phòng đơn của báo giá: tổng các dòng lưu trú (GET /pricing, bản in, email). */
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
  const idsOf = (optionId: number) =>
    new Set(mapping.filter((m) => m.quotationOptionId === optionId).map((m) => m.quotationItemId));
  const byOption = options.map((o) => ({
    optionId: o.quotationOptionId!,
    code: o.code!,
    isSelected: !!o.isSelected,
    auto: totalOf(pricing, idsOf(o.quotationOptionId!)),
  }));
  const selected = byOption.find((o) => o.isSelected);
  const auto = selected ? selected.auto : byOption.length ? 0 : totalOf(pricing, null);
  if (pricing.sent) {
    const stored =
      pricing.header.singleRoomSupplement === null ? null : Number(pricing.header.singleRoomSupplement);
    return { auto, manual: stored, effective: stored ?? auto, source: 'LOCKED', byOption };
  }
  return { auto, manual: null, effective: auto, source: 'AUTO', byOption };
}
