import type { Insertable } from 'kysely';
import type { DB, Executor } from '../../db/database.js';
import {
  priceQuotation,
  type AdjustmentResult,
  type EngineItem,
  type ItemResult,
} from './pricing-engine/index.js';
import { quotationPricingContextRepository as ctxRepo } from './quotation-pricing-context.repository.js';
import { quotationItemsRepository } from './quotation-items.repository.js';
import { loadPricing } from './quotation-pricing-input.js';

export const toAdjustmentRow = (
  quotationId: number,
  itemId: number,
  a: AdjustmentResult,
): Insertable<DB['quotationItemAdjustment']> => ({
  quotationId,
  quotationItemId: itemId,
  pricingRuleId: a.ruleId,
  ruleCode: a.ruleCode,
  ruleName: a.ruleName,
  kind: a.kind,
  source: a.source,
  valueMode: a.valueMode,
  valueAmount: a.valueAmount,
  valueCurrency: a.valueCurrency,
  focPaidQuantity: a.focPaidQuantity,
  focFreeQuantity: a.focFreeQuantity,
  serviceDates: a.serviceDates,
  hitOccurrences: a.hitOccurrences,
  unitDelta: a.unitDelta,
  totalDelta: a.totalDelta,
  focQuantity: a.focQuantity,
  isEnabled: a.isEnabled,
  disabledReason: a.disabledReason,
  decidedBy: a.decidedBy,
  decidedAt: a.decidedAt,
});

/** Giá trị engine ghi lên dòng (cột sinh tự động do DB tính). */
const itemPatch = (r: ItemResult) => ({
  supplierFocQuantity: r.supplierFocQuantity,
  costQuantity: r.costQuantity,
  saleQuantity: r.saleQuantity,
  singleSupplementCost: r.singleSupplementCost,
  singleSupplementPrice: r.singleSupplementPrice,
  costUnitPrice: r.costUnitPrice,
  markupPercent: r.markupPercent,
  unitPrice: r.unitPrice,
});

/** Dòng còn phòng đơn hoặc phụ thu phòng đơn nhập tay (E1-06). */
const hasSingles = (i: EngineItem) => (i.singleRoomCount ?? 0) > 0 || (i.singleSupplementOverride ?? null) !== null;

/**
 * Tính lại giá theo quy tắc hiện tại rồi ghi xuống DB (SPEC §6.6). Gọi trong transaction của thao
 * tác ghi, sau khi dòng/header đã lưu. `itemIds` bỏ trống = cả báo giá. Quyết định bật/tắt cũ được
 * giữ theo (dòng, quy tắc); dòng không phải dịch vụ không bị đụng tới.
 */
export async function repriceQuotation(db: Executor, quotationId: number, itemIds?: number[]) {
  const { input } = await loadPricing(db, quotationId);
  const result = priceQuotation(input);
  const targets = result.items.filter(
    (r) =>
      (!itemIds || itemIds.includes(r.itemId)) &&
      input.items.find((i) => i.id === r.itemId)!.itemType === 'SERVICE',
  );
  for (const r of targets) {
    const source = input.items.find((i) => i.id === r.itemId)!;
    // E1-06: chỉ dòng lưu trú có phòng đơn / phụ thu nhập tay; dòng khác (kể cả vừa đổi loại) xoá về 0 / null.
    const clearSingles = source.serviceCategory !== 'ACCOMMODATION' && hasSingles(source);
    await quotationItemsRepository.updateItem(db, r.itemId, {
      ...itemPatch(r),
      ...(clearSingles && { singleRoomCount: 0, singleSupplementOverride: null }),
    });
  }
  // E1-06: dòng không phải dịch vụ (OTHER/ADJUSTMENT, kể cả vừa đổi loại) không đi qua engine; còn phòng đơn
  // thì xoá hẳn để cột sinh phụ thu không còn cộng vào tổng.
  for (const i of input.items.filter(
    (x) => (!itemIds || itemIds.includes(x.id)) && x.itemType !== 'SERVICE' && hasSingles(x),
  ))
    await quotationItemsRepository.updateItem(db, i.id, {
      singleRoomCount: 0,
      singleSupplementCost: 0,
      singleSupplementPrice: 0,
      singleSupplementOverride: null,
    });
  await ctxRepo.replaceAdjustments(
    db,
    quotationId,
    targets.map((r) => r.itemId),
    targets.flatMap((r) => r.adjustments.map((a) => toAdjustmentRow(quotationId, r.itemId, a))),
  );
  return result;
}
