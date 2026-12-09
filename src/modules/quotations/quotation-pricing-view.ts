import type { AdjustmentResult, ItemResult, PricingResult } from './pricing-engine/index.js';
import type { LoadedPricing } from './quotation-pricing-input.js';

/** Chuyển kết quả engine / dữ liệu đã lưu sang response của `GET /pricing` và `preview`. */

type ItemRow = LoadedPricing['items'][number];

export const adjustmentView = (a: AdjustmentResult) => ({
  ruleId: a.ruleId,
  ruleCode: a.ruleCode,
  ruleName: a.ruleName,
  kind: a.kind,
  source: a.source,
  value:
    a.valueMode && a.valueAmount !== null
      ? { mode: a.valueMode, amount: a.valueAmount, currency: a.valueCurrency }
      : null,
  focPolicy:
    a.focPaidQuantity && a.focFreeQuantity ? { paid: a.focPaidQuantity, free: a.focFreeQuantity } : null,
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

const netOf = (row: ItemRow) =>
  row.sourceUnitPrice === null || !row.sourceCurrencyCode
    ? null
    : {
        amount: Number(row.sourceUnitPrice),
        currencyCode: row.sourceCurrencyCode,
        conversionRate: row.conversionRate === null ? null : Number(row.conversionRate),
      };

/** Kết quả đã lưu của một dòng, ở dạng ItemResult (nguồn FOC/markup suy từ điều chỉnh đã lưu). */
export function storedResult(row: ItemRow, stored: AdjustmentResult[], fresh: ItemResult): ItemResult {
  const enabled = (kind: string) => stored.find((a) => a.kind === kind && a.isEnabled);
  const markupRule = enabled('MARKUP');
  const manual = row.salePriceMode === 'MANUAL';
  const priceFoc = !!row.focPaidQuantity && !!row.focFreeQuantity;
  return {
    ...fresh,
    supplierFocQuantity: Number(row.supplierFocQuantity),
    costQuantity: Number(row.costQuantity),
    saleQuantity: Number(row.saleQuantity),
    singleSupplementCostTotal: Number(row.singleSupplementCostTotal ?? 0),
    singleSupplementTotal: Number(row.singleSupplementTotal ?? 0),
    focSource: row.focMode === 'MANUAL' ? 'MANUAL' : enabled('FOC') ? 'RULE' : priceFoc ? 'PRICE' : 'NONE',
    adjustments: stored,
    baseCostUnitPrice: Number(row.baseCostUnitPrice),
    costUnitPrice: Number(row.costUnitPrice),
    markupPercent: row.markupPercent === null ? null : Number(row.markupPercent),
    markupSource: manual ? 'MANUAL' : markupRule ? 'RULE' : 'QUOTATION',
    markupRuleId: manual ? null : (markupRule?.ruleId ?? null),
    salePriceMode: row.salePriceMode as ItemResult['salePriceMode'],
    unitPrice: Number(row.unitPrice),
    costTotalAmount: Number(row.costTotalAmount ?? 0),
    totalAmount: Number(row.totalAmount ?? 0),
  };
}

export function itemView(r: ItemResult, row: ItemRow, included: boolean) {
  return {
    itemId: r.itemId,
    evaluated: r.evaluated,
    serviceDates: r.serviceDates,
    net: netOf(row),
    baseCostUnitPrice: r.baseCostUnitPrice,
    quantity: Number(row.quantity),
    supplierFocQuantity: r.supplierFocQuantity,
    focMode: row.focMode as 'AUTO' | 'MANUAL',
    focSource: r.focSource,
    costQuantity: r.costQuantity,
    saleQuantity: r.saleQuantity,
    singleRoomCount: Number(row.singleRoomCount ?? 0),
    singleSupplement: {
      cost: r.singleSupplementCost,
      price: r.singleSupplementPrice,
      costTotal: r.singleSupplementCostTotal,
      total: r.singleSupplementTotal,
    },
    occurrenceCount: Number(row.occurrenceCount),
    adjustments: r.adjustments.map(adjustmentView),
    costUnitPrice: r.costUnitPrice,
    markup: { percent: r.markupPercent, source: r.markupSource, ruleId: r.markupRuleId },
    salePriceMode: r.salePriceMode,
    unitPrice: r.unitPrice,
    costTotalAmount: r.costTotalAmount,
    totalAmount: r.totalAmount,
    included,
  };
}

interface RuleSum {
  ruleId: number;
  ruleCode: string;
  ruleName: string;
  kind: string;
  itemIds: number[];
  totalDelta: number;
  on: number;
}

/** Gom điều chỉnh theo quy tắc cho panel "Quy tắc đã áp" (chỉ dòng đang được cộng). */
export function ruleSummary(items: ItemResult[]) {
  const map = new Map<number, RuleSum>();
  for (const item of items)
    for (const a of item.adjustments) {
      const s = map.get(a.ruleId) ?? {
        ruleId: a.ruleId,
        ruleCode: a.ruleCode,
        ruleName: a.ruleName,
        kind: a.kind,
        itemIds: [],
        totalDelta: 0,
        on: 0,
      };
      s.itemIds.push(item.itemId);
      if (a.isEnabled) {
        s.on += 1;
        s.totalDelta = Math.round((s.totalDelta + (a.totalDelta ?? 0)) * 100) / 100;
      }
      map.set(a.ruleId, s);
    }
  return [...map.values()].map(({ on, ...s }) => ({
    ...s,
    state: on === s.itemIds.length ? ('ON' as const) : on === 0 ? ('OFF' as const) : ('PARTIAL' as const),
  }));
}

const same = (a: number | null, b: number | null) => (a ?? 0) === (b ?? 0);

type DriftReason = 'RULE_ADDED' | 'RULE_CHANGED' | 'RULE_REMOVED';

/** Lệch giữa điều chỉnh đã lưu và kết quả nếu áp lại quy tắc hiện tại (SPEC §6.7). */
export function driftOf(stored: ItemResult[], fresh: PricingResult) {
  const drift: {
    itemId: number;
    reason: DriftReason;
    ruleId: number | null;
    storedCostUnitPrice: number;
    freshCostUnitPrice: number;
  }[] = [];
  for (const s of stored) {
    const f = fresh.items.find((x) => x.itemId === s.itemId);
    if (!f?.evaluated) continue;
    for (const ruleId of new Set([...s.adjustments, ...f.adjustments].map((a) => a.ruleId))) {
      const a = s.adjustments.find((x) => x.ruleId === ruleId);
      const b = f.adjustments.find((x) => x.ruleId === ruleId);
      let reason: DriftReason | null = null;
      if (!a) reason = 'RULE_ADDED';
      else if (!b) reason = 'RULE_REMOVED';
      else if (
        !same(a.unitDelta, b.unitDelta) ||
        !same(a.valueAmount, b.valueAmount) ||
        !same(a.focQuantity, b.focQuantity) ||
        a.hitOccurrences !== b.hitOccurrences ||
        a.ruleName !== b.ruleName ||
        a.ruleCode !== b.ruleCode
      )
        reason = 'RULE_CHANGED';
      if (reason)
        drift.push({
          itemId: s.itemId,
          reason,
          ruleId,
          storedCostUnitPrice: s.costUnitPrice,
          freshCostUnitPrice: f.costUnitPrice,
        });
    }
  }
  return drift;
}
