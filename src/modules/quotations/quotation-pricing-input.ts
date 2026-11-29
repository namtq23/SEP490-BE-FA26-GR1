import type { Executor } from '../../db/database.js';
import { NotFoundError } from '../../shared/errors/index.js';
import { pricingRulesRepository } from '../pricing-rules/pricing-rules.repository.js';
import { toRuleDto } from '../pricing-rules/pricing-rules.service.js';
import type {
  AdjustmentResult,
  EngineEvent,
  EngineInput,
  EngineItem,
  Mode,
  RuleDecision,
} from './pricing-engine/index.js';
import { quotationPricingContextRepository as ctxRepo } from './quotation-pricing-context.repository.js';
import { addDays, diffDays } from './pricing-engine/calendar.js';

type AdjustmentRow = Awaited<ReturnType<typeof ctxRepo.adjustments>>[number];
type ItemRow = Awaited<ReturnType<typeof ctxRepo.items>>[number];

const iso = (v: unknown) => (v instanceof Date ? v.toISOString() : v == null ? null : String(v));

/** Dòng điều chỉnh đã lưu → dạng kết quả engine (để hiển thị và so lệch). */
export function toAdjustment(a: AdjustmentRow): AdjustmentResult {
  return {
    ruleId: a.pricingRuleId,
    ruleCode: a.ruleCode,
    ruleName: a.ruleName,
    kind: a.kind as AdjustmentResult['kind'],
    source: a.source as AdjustmentResult['source'],
    valueMode: a.valueMode as AdjustmentResult['valueMode'],
    valueAmount: a.valueAmount === null ? null : Number(a.valueAmount),
    valueCurrency: a.valueCurrency,
    focPaidQuantity: a.focPaidQuantity,
    focFreeQuantity: a.focFreeQuantity,
    serviceDates: a.serviceDates,
    hitOccurrences: Number(a.hitOccurrences),
    unitDelta: a.unitDelta === null ? null : Number(a.unitDelta),
    totalDelta: a.totalDelta === null ? null : Number(a.totalDelta),
    focQuantity: a.focQuantity === null ? null : Number(a.focQuantity),
    isEnabled: a.isEnabled,
    disabledReason: a.disabledReason,
    decidedBy: a.decidedBy,
    decidedAt: iso(a.decidedAt),
  };
}

/**
 * Phụ thu phòng đơn NET/đêm của ô giá theo tiền báo giá: cùng tiền thì giữ nguyên, khác thì dùng tỷ giá đã
 * lưu trên dòng (cùng cách quotation-single-supplement); không quy đổi được → null.
 */
export function singleSupplementPerNight(r: ItemRow, quotationCurrency?: string): number | null {
  if (r.singleSupplement === null) return null;
  const raw = Number(r.singleSupplement);
  if (r.priceCurrencyCode === quotationCurrency) return raw;
  if (r.conversionRate !== null && r.priceCurrencyCode === r.sourceCurrencyCode)
    return raw * Number(r.conversionRate);
  return null;
}

export function toEngineItem(
  r: ItemRow,
  decisions: Map<number, RuleDecision>,
  quotationCurrency?: string,
): EngineItem {
  return {
    id: r.id,
    itemType: r.itemType,
    priceSource: r.priceSource,
    serviceCategory: r.serviceCategory,
    dayNumber: r.dayNumber ?? null,
    supplierId: r.supplierId ?? null,
    starTierIds: (r.starTierIds ?? []).map(Number),
    regionId: r.regionId === null ? null : Number(r.regionId),
    quantity: Number(r.quantity),
    occurrenceCount: Number(r.occurrenceCount),
    costQuantity: Number(r.costQuantity),
    saleQuantity: Number(r.saleQuantity),
    supplierFocQuantity: Number(r.supplierFocQuantity),
    focMode: r.focMode as Mode,
    priceFocPolicy:
      r.focPaidQuantity && r.focFreeQuantity ? { paid: r.focPaidQuantity, free: r.focFreeQuantity } : null,
    baseCostUnitPrice: Number(r.baseCostUnitPrice),
    salePriceMode: r.salePriceMode as Mode,
    unitPrice: Number(r.unitPrice),
    included: r.included,
    decisions,
    singleRoomCount: Number(r.singleRoomCount ?? 0),
    singleSupplementPerNight: singleSupplementPerNight(r, quotationCurrency),
    singleSupplementOverride:
      r.singleSupplementOverride === null || r.singleSupplementOverride === undefined
        ? null
        : Number(r.singleSupplementOverride),
  };
}

function groupEvents(rows: Awaited<ReturnType<typeof ctxRepo.eventRanges>>): EngineEvent[] {
  const byCode = new Map<string, EngineEvent>();
  for (const r of rows) {
    const e = byCode.get(r.code) ?? { code: r.code, disabled: r.disabled, ranges: [] };
    e.ranges.push({ from: r.dateFrom, to: r.dateTo });
    byCode.set(r.code, e);
  }
  return [...byCode.values()];
}

/** Ghi đè header khi tính thử (preview/lịch giá). Đổi ngày đi thì ngày về dịch theo, giữ số đêm. */
export interface HeaderOverride {
  startDate?: string;
  payingGuestCount?: number;
  focGuestCount?: number;
  marketSegmentId?: number;
  markupPercent?: number;
}

function withHeader(
  q: { startDate: string; endDate: string },
  o: HeaderOverride = {},
): Partial<HeaderOverride & { endDate: string }> {
  const shift = o.startDate ? diffDays(q.startDate, o.startDate) : 0;
  const defined = Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined));
  return { ...defined, ...(shift && { endDate: addDays(q.endDate, shift) }) };
}

export interface LoadedPricing {
  /** Header đang lưu (chưa ghi đè). */
  header: NonNullable<Awaited<ReturnType<typeof ctxRepo.header>>>;
  input: EngineInput;
  sent: boolean;
  /** Điều chỉnh đang lưu theo dòng. */
  stored: Map<number, AdjustmentResult[]>;
  items: ItemRow[];
}

/**
 * Nạp toàn bộ ngữ cảnh để chạy engine cho một báo giá (SPEC §6.3). Khoảng ngày xét quy tắc
 * mở rộng thêm 60 ngày sau ngày về, đủ cho dòng KS nhiều đêm gắn ngày cuối.
 */
export async function loadPricing(
  db: Executor,
  quotationId: number,
  opts: { header?: HeaderOverride; since?: string; until?: string } = {},
): Promise<LoadedPricing> {
  const row = await ctxRepo.header(db, quotationId);
  if (!row) throw new NotFoundError('báo giá', quotationId);
  const q = { ...row, ...withHeader(row, opts.header) };
  const to = [addDays(q.endDate, 60), opts.until ? addDays(opts.until, 60) : ''].sort().at(-1)!;
  const from = opts.since && opts.since < q.startDate ? opts.since : q.startDate;
  const [items, ruleIds, seasons, events, segment, floor, adjustments] = await Promise.all([
    ctxRepo.items(db, quotationId),
    ctxRepo.candidateRuleIds(db, from, to),
    ctxRepo.seasons(db, from, to),
    ctxRepo.eventRanges(db, from, to),
    ctxRepo.segment(db, q.marketSegmentId),
    ctxRepo.marginFloorPct(db, q.startDate),
    ctxRepo.adjustments(db, quotationId),
  ]);
  const [ruleRows, conditions] = await Promise.all([
    pricingRulesRepository.findRulesByIds(db, ruleIds),
    pricingRulesRepository.listConditions(db, ruleIds),
  ]);
  const stored = new Map<number, AdjustmentResult[]>();
  adjustments.forEach((row) => {
    const list = stored.get(row.quotationItemId) ?? [];
    list.push(toAdjustment(row));
    stored.set(row.quotationItemId, list);
  });
  const decisionsOf = (itemId: number) =>
    new Map(
      (stored.get(itemId) ?? []).map((a) => [
        a.ruleId,
        {
          isEnabled: a.isEnabled,
          disabledReason: a.disabledReason,
          decidedBy: a.decidedBy,
          decidedAt: a.decidedAt,
        },
      ] as const),
    );
  return {
    header: row,
    sent: q.sentAt !== null,
    stored,
    items,
    input: {
      quotation: {
        startDate: q.startDate,
        endDate: q.endDate,
        pricingDate: q.pricingDate,
        payingGuestCount: q.payingGuestCount,
        focGuestCount: q.focGuestCount,
        marketSegmentId: q.marketSegmentId,
        currencyCode: q.currencyCode,
        exchangeRateBaseCurrency: q.exchangeRateBaseCurrency,
        exchangeRate: Number(q.exchangeRate),
        markupPercent: q.markupPercent === null ? null : Number(q.markupPercent),
        supplierFocToCustomer: q.supplierFocToCustomer,
      },
      items: items.map((r) => toEngineItem(r, decisionsOf(r.id), q.currencyCode)),
      rules: ruleRows.map((r) => toRuleDto(r, conditions)),
      seasons: seasons.map((s) => ({ ...s, priority: Number(s.priority) })),
      events: groupEvents(events),
      segment: segment
        ? {
            markupMin: segment.markupMin === null ? null : Number(segment.markupMin),
            markupMax: segment.markupMax === null ? null : Number(segment.markupMax),
          }
        : null,
      marginFloorPct: floor,
    },
  };
}
