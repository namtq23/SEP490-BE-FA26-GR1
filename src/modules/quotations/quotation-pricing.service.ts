import type { Executor } from '../../db/database.js';
import type { TxRunner } from '../../db/transaction.js';
import { BusinessRuleError } from '../../shared/errors/index.js';
import { pricesRepository } from '../prices/prices.repository.js';
import {
  priceQuotation,
  quotationWarnings,
  totalsOf,
  type EngineInput,
  type PricingWarning,
} from './pricing-engine/index.js';
import { addDays, diffDays } from './pricing-engine/calendar.js';
import { assertQuotationManager } from './quotation-access.js';
import {
  loadQuotationDetail,
  requireEditableQuotation,
  requireQuotation,
  type QuotationRepos,
} from './quotation-detail.js';
import { deriveConversionRate, round } from './quotation-pricing.js';
import { quotationPricingContextRepository as ctxRepo } from './quotation-pricing-context.repository.js';
import { loadPricing, type LoadedPricing } from './quotation-pricing-input.js';
import type {
  PricingCalendarBody,
  PricingPreviewBody,
  RuleDecisionBody,
} from './quotation-pricing.schemas.js';
import { driftOf, itemView, ruleSummary, storedResult } from './quotation-pricing-view.js';
import { repriceQuotation } from './quotation-repricing.js';
import { quotationPaxTiers } from './quotation-pax-tiers.js';
import { singleSupplementState } from './quotation-single-supplement.js';
import { quotationSource } from './quotation-source.repository.js';

export interface QuotationPricingServiceDeps extends QuotationRepos {
  db: Executor;
  runInTx: TxRunner;
}

/** Kết quả đã lưu (số trên DB) của từng dòng + tổng các dòng đang được cộng. */
function storedState(loaded: LoadedPricing) {
  const fresh = priceQuotation(loaded.input);
  const items = loaded.items.map((row, i) =>
    storedResult(row, loaded.stored.get(row.id) ?? [], fresh.items[i]!),
  );
  const included = items.filter((_, i) => loaded.input.items[i]!.included);
  return { fresh, items, included, totals: totalsOf(included, loaded.input.quotation.payingGuestCount) };
}

/** Ghi đè dòng / bỏ áp giả định cho preview (SPEC endpoints §2). */
async function applyItemOverrides(
  db: Executor,
  quotationId: number,
  input: EngineInput,
  body: PricingPreviewBody,
) {
  for (const o of body.items) {
    const item = input.items.find((i) => i.id === o.itemId);
    if (!item) throw new BusinessRuleError(`Dòng #${o.itemId} không thuộc báo giá này`);
    if (o.servicePriceId) {
      await quotationSource(db, quotationId, {
        dayNumber: item.dayNumber ?? 1,
        servicePriceId: o.servicePriceId,
      });
      const price = (await pricesRepository.findServicePrice(db, o.servicePriceId))!;
      const rate = deriveConversionRate(price.currencyCode, input.quotation);
      if (rate === null || price.netPrice === null)
        throw new BusinessRuleError(
          `Không quy đổi được giá ${price.currencyCode} → ${input.quotation.currencyCode}`,
        );
      item.baseCostUnitPrice = round(Number(price.netPrice) * rate, 6);
      item.priceFocPolicy =
        price.focPaidQuantity && price.focFreeQuantity
          ? { paid: price.focPaidQuantity, free: price.focFreeQuantity }
          : null;
      item.priceSource = 'REPOSITORY';
    }
    if (o.quantity !== undefined) {
      if (item.saleQuantity === item.quantity) item.saleQuantity = o.quantity;
      item.quantity = o.quantity;
      if (item.focMode === 'MANUAL') item.costQuantity = Math.max(o.quantity - item.supplierFocQuantity, 0);
    }
    if (o.occurrenceCount !== undefined) item.occurrenceCount = o.occurrenceCount;
    if (o.unitPrice !== undefined) item.unitPrice = o.unitPrice;
    item.salePriceMode = o.salePriceMode ?? (o.unitPrice !== undefined ? 'MANUAL' : item.salePriceMode);
  }
  for (const d of body.disabledRules)
    for (const item of input.items.filter((i) => !d.itemIds || d.itemIds.includes(i.id)))
      item.decisions = new Map([
        ...item.decisions,
        [d.ruleId, { isEnabled: false, disabledReason: 'Tính thử', decidedBy: null, decidedAt: null }],
      ]);
}

export function createQuotationPricingService(deps: QuotationPricingServiceDeps) {
  const { db, runInTx } = deps;
  const repos: QuotationRepos = { quotations: deps.quotations, items: deps.items };

  const write = (actorId: number, quotationId: number, fn: (trx: Executor) => Promise<void>) =>
    runInTx(actorId, async (trx) => {
      const q = await requireEditableQuotation(trx, repos, quotationId);
      await assertQuotationManager(trx, q, actorId);
      await fn(trx);
      return loadQuotationDetail(trx, repos, quotationId);
    });

  const decide = (
    actorId: number,
    quotationId: number,
    ruleId: number,
    itemId: number | null,
    b: RuleDecisionBody,
  ) =>
    write(actorId, quotationId, async (trx) => {
      const changed = await ctxRepo.setDecision(trx, quotationId, ruleId, itemId === null ? null : [itemId], {
        isEnabled: b.enabled,
        disabledReason: b.enabled ? null : b.reason!,
        decidedBy: actorId,
      });
      if (!changed) throw new BusinessRuleError('Quy tắc không áp cho dòng này');
      await repriceQuotation(trx, quotationId, itemId === null ? undefined : [itemId]);
    });

  return {
    /** Chuỗi giá đã lưu, cảnh báo và lệch so với quy tắc hiện tại (SPEC §6.7). */
    async get(quotationId: number) {
      await requireQuotation(db, repos, quotationId);
      const loaded = await loadPricing(db, quotationId);
      const { fresh, items, included, totals } = storedState(loaded);
      const drift = loaded.sent ? [] : driftOf(items, fresh);
      const warnings: PricingWarning[] = [
        ...fresh.items.flatMap((i) => i.warnings),
        ...quotationWarnings(totals, loaded.input),
      ];
      if (drift.length)
        warnings.push({
          code: 'RULE_DRIFT',
          message: `${new Set(drift.map((d) => d.itemId)).size} dòng khác với quy tắc hiện tại: bấm "Áp lại" để cập nhật`,
        });
      return {
        quotationId,
        currencyCode: loaded.header.currencyCode,
        pricingDate: loaded.header.pricingDate,
        marginFloorPct: loaded.input.marginFloorPct,
        items: items.map((r, i) => itemView(r, loaded.items[i]!, loaded.input.items[i]!.included)),
        totals,
        singleSupplement: await singleSupplementState(db, repos, quotationId, loaded),
        rules: ruleSummary(included),
        warnings,
        drift,
      };
    },

    /** Tính thử với header/dòng ghi đè, không ghi DB. */
    async preview(quotationId: number, body: PricingPreviewBody) {
      await requireQuotation(db, repos, quotationId);
      const { items: _i, disabledRules: _d, ...header } = body;
      const [current, loaded] = await Promise.all([
        loadPricing(db, quotationId),
        loadPricing(db, quotationId, { header }),
      ]);
      const before = storedState(current).totals;
      await applyItemOverrides(db, quotationId, loaded.input, body);
      const result = priceQuotation(loaded.input);
      const stored = new Map(current.items.map((r) => [r.id, r]));
      const included = result.items.filter((_, i) => loaded.input.items[i]!.included);
      return {
        quotationId,
        currencyCode: loaded.header.currencyCode,
        pricingDate: loaded.header.pricingDate,
        marginFloorPct: loaded.input.marginFloorPct,
        items: result.items.map((r, i) => itemView(r, loaded.items[i]!, loaded.input.items[i]!.included)),
        totals: result.totals,
        rules: ruleSummary(included),
        warnings: result.warnings,
        compare: {
          pricePerPerson: { from: before.pricePerPerson, to: result.totals.pricePerPerson },
          marginPct: { from: before.marginPct, to: result.totals.marginPct },
          totalAmount: { from: before.totalAmount, to: result.totals.totalAmount },
          changedItemIds: result.items
            .filter((r) => {
              const row = stored.get(r.itemId)!;
              return r.unitPrice !== Number(row.unitPrice) || r.costUnitPrice !== Number(row.costUnitPrice);
            })
            .map((r) => r.itemId),
        },
      };
    },

    /** Lịch giá: giá/pax theo từng ngày khởi hành (BE-RUL-08), giữ số đêm của tour. */
    async calendar(quotationId: number, body: PricingCalendarBody) {
      await requireQuotation(db, repos, quotationId);
      const { startDates, ...header } = body;
      const sorted = [...startDates].sort();
      const base = await ctxRepo.header(db, quotationId);
      const nights = diffDays(base!.startDate, base!.endDate);
      const loaded = await loadPricing(db, quotationId, {
        header,
        since: sorted[0],
        until: addDays(sorted.at(-1)!, nights),
      });
      return {
        days: startDates.map((startDate) => {
          const input: EngineInput = {
            ...loaded.input,
            quotation: { ...loaded.input.quotation, startDate, endDate: addDays(startDate, nights) },
          };
          const r = priceQuotation(input);
          return {
            startDate,
            pricePerPerson: r.totals.pricePerPerson,
            marginPct: r.totals.marginPct,
            totalAmount: r.totals.totalAmount,
            totalCostAmount: r.totals.totalCostAmount,
            warningCodes: [...new Set(r.warnings.map((w) => w.code))],
          };
        }),
      };
    },

    /** Giá theo bậc số khách × phương án, chạy lại quy tắc theo cỡ đoàn từng bậc (không ghi DB). */
    async paxTiers(quotationId: number) {
      await requireQuotation(db, repos, quotationId);
      return quotationPaxTiers(db, quotationId);
    },

    reprice: (actorId: number, quotationId: number, itemIds?: number[]) =>
      write(actorId, quotationId, async (trx) => {
        await repriceQuotation(trx, quotationId, itemIds);
      }),

    setItemRule: (
      actorId: number,
      quotationId: number,
      itemId: number,
      ruleId: number,
      b: RuleDecisionBody,
    ) => decide(actorId, quotationId, ruleId, itemId, b),

    setQuotationRule: (actorId: number, quotationId: number, ruleId: number, b: RuleDecisionBody) =>
      decide(actorId, quotationId, ruleId, null, b),
  };
}

export type QuotationPricingService = ReturnType<typeof createQuotationPricingService>;
