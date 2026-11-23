import type { Executor } from '../../db/database.js';
import { pricingRulesRepository } from '../pricing-rules/pricing-rules.repository.js';
import { toRuleDto } from '../pricing-rules/pricing-rules.service.js';
import { addDays } from '../quotations/pricing-engine/calendar.js';
import { priceQuotation, type EngineEvent, type EngineItem } from '../quotations/pricing-engine/index.js';
import { round } from '../quotations/quotation-pricing.js';
import { quotationPricingContextRepository as ctxRepo } from '../quotations/quotation-pricing-context.repository.js';
import type { PriceEffectiveBody } from './price-effective.schemas.js';
import { priceEffectiveRepository as repo } from './price-effective.repository.js';
import { pricesRepository } from './prices.repository.js';
import { repositoryCategories } from './repository-scope.js';

const pad = (n: number) => String(n).padStart(2, '0');
/** Mốc "đặt trước N ngày" của báo giá tạo hôm nay (DB dùng CURRENT_DATE, giờ địa phương). */
const todayLocal = () => {
  const d = new Date();
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
};

function groupEvents(rows: Awaited<ReturnType<typeof ctxRepo.eventRanges>>): EngineEvent[] {
  const byCode = new Map<string, EngineEvent>();
  for (const r of rows) {
    const e = byCode.get(r.code) ?? { code: r.code, disabled: r.disabled, ranges: [] };
    e.ranges.push({ from: r.dateFrom, to: r.dateTo });
    byCode.set(r.code, e);
  }
  return [...byCode.values()];
}

/**
 * Giá thực của ô Kho giá (UC-K01): dựng một dòng báo giá giả định (ngày 1, đúng số đêm, đúng cỡ đoàn)
 * rồi chạy chính engine giá của báo giá — nên khớp từng đồng với giá vốn khi thêm dịch vụ đó vào báo giá.
 */
export function createPriceEffectiveService(deps: { db: Executor }) {
  const { db } = deps;
  return {
    async effective(actorId: number, body: PriceEffectiveBody) {
      const categories = repositoryCategories(await pricesRepository.repositoryAccess(db, actorId));
      const ids = [...new Set(body.priceIds)];
      // Cột của view v_price_repository đều nullable về kiểu; ô có trong view luôn có đủ các cột này.
      const found = (await repo.findForPricing(db, ids, categories))
        .filter((r) => r.netPrice !== null)
        .map((r) => ({
          ...r,
          id: r.id!,
          serviceCategory: r.serviceCategory!,
          currencyCode: r.currencyCode!,
        }));
      const endDate = addDays(body.startDate, body.nights);
      const to = addDays(endDate, 60);
      const [ruleIds, seasons, events, segment] = await Promise.all([
        ctxRepo.candidateRuleIds(db, body.startDate, to),
        ctxRepo.seasons(db, body.startDate, to),
        ctxRepo.eventRanges(db, body.startDate, to),
        body.marketSegmentId ? ctxRepo.segment(db, body.marketSegmentId) : Promise.resolve(undefined),
      ]);
      const [ruleRows, conditions] = await Promise.all([
        pricingRulesRepository.findRulesByIds(db, ruleIds),
        pricingRulesRepository.listConditions(db, ruleIds),
      ]);
      const rules = ruleRows.map((r) => toRuleDto(r, conditions));

      const results = new Map<number, ReturnType<typeof priceQuotation>['items'][number]>();
      for (const currency of new Set(found.map((r) => r.currencyCode))) {
        const rows = found.filter((r) => r.currencyCode === currency);
        const items: EngineItem[] = rows.map((r) => ({
          id: r.id,
          itemType: 'SERVICE',
          priceSource: 'REPOSITORY',
          serviceCategory: r.serviceCategory,
          dayNumber: 1,
          supplierId: r.supplierId,
          starTierIds: (r.starTierIds ?? []).map(Number),
          regionId: r.regionId === null ? null : Number(r.regionId),
          quantity: body.payingGuestCount,
          occurrenceCount: r.serviceCategory === 'ACCOMMODATION' ? body.nights : 1,
          costQuantity: body.payingGuestCount,
          saleQuantity: body.payingGuestCount,
          supplierFocQuantity: 0,
          focMode: 'AUTO',
          priceFocPolicy:
            r.focPaidQuantity && r.focFreeQuantity
              ? { paid: r.focPaidQuantity, free: r.focFreeQuantity }
              : null,
          baseCostUnitPrice: Number(r.netPrice),
          salePriceMode: 'AUTO',
          unitPrice: 0,
          included: true,
          decisions: new Map(),
        }));
        const priced = priceQuotation({
          quotation: {
            startDate: body.startDate,
            endDate,
            pricingDate: todayLocal(),
            payingGuestCount: body.payingGuestCount,
            focGuestCount: 0,
            marketSegmentId: body.marketSegmentId ?? 0,
            currencyCode: currency,
            exchangeRateBaseCurrency: currency,
            exchangeRate: 1,
            markupPercent: null,
          },
          items,
          rules,
          seasons: seasons.map((s) => ({ ...s, priority: Number(s.priority) })),
          events: groupEvents(events),
          segment: segment
            ? {
                markupMin: segment.markupMin === null ? null : Number(segment.markupMin),
                markupMax: segment.markupMax === null ? null : Number(segment.markupMax),
              }
            : null,
          marginFloorPct: null,
        });
        priced.items.forEach((r) => results.set(r.itemId, r));
      }

      const items = found.flatMap((row) => {
        const r = results.get(row.id);
        if (!r) return [];
        const net = Number(row.netPrice);
        return [
          {
            priceId: row.id,
            serviceCategory: row.serviceCategory as 'ACCOMMODATION',
            currencyCode: row.currencyCode,
            netPrice: net,
            effectiveUnitPrice: r.costUnitPrice,
            adjustmentTotal: round(r.costUnitPrice - net, 6),
            adjustments: r.adjustments
              .filter((a) => a.isEnabled && a.kind !== 'MARKUP')
              .map((a) => ({
                ruleId: a.ruleId,
                ruleCode: a.ruleCode,
                ruleName: a.ruleName,
                kind: a.kind as 'SURCHARGE' | 'DISCOUNT' | 'FOC',
                valueMode: a.valueMode,
                valueAmount: a.valueAmount,
                unitDelta: a.unitDelta,
                hitOccurrences: a.hitOccurrences,
                serviceDates: a.serviceDates,
              })),
            warnings: r.warnings.map((w) => w.message),
          },
        ];
      });
      const got = new Set(items.map((i) => i.priceId));
      return {
        context: {
          startDate: body.startDate,
          nights: body.nights,
          marketSegmentId: body.marketSegmentId ?? null,
          payingGuestCount: body.payingGuestCount,
        },
        items,
        missingPriceIds: ids.filter((id) => !got.has(id)),
      };
    },
  };
}

export type PriceEffectiveService = ReturnType<typeof createPriceEffectiveService>;
