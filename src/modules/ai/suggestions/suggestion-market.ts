import type { createPreferencesService } from '../ait/preferences.service.js';
import type { Executor } from '../../../db/database.js';
import { preferencesRepository } from '../ait/preferences.repository.js';
import { tourQuotationRepository } from '../../tours/tour-quotation.repository.js';
import { addTourDays } from '../../tours/tour-quotation.service.js';
import { suggestionMarketRepository as repo } from './suggestion-market.repository.js';

export type TourFit = Awaited<ReturnType<ReturnType<typeof createPreferencesService>['tourFit']>>;
export interface MarketSuggestion {
  marketFit: {
    value: number;
    normalized: number;
    confidence: string;
    groupCount: number;
    /** Thị trường của yêu cầu, để FE ghi "Hợp khách <thị trường>" (FE-AIT-01). */
    marketSegment?: { id: number; name: string } | null;
  };
  risks: TourFit['risks'];
  strengths: TourFit['strengths'];
  crossMarket: { marketSegment: { id: number; name: string }; normalized: number; groupCount: number }[];
  fixes: unknown[];
  scoreIfFixed: number | null;
  recommendFixed: boolean;
  citations: number[];
}

export async function enrichMarketSuggestion(
  db: Executor,
  preferences: ReturnType<typeof createPreferencesService>,
  input: {
    tourId: number;
    marketSegmentId: number;
    startDate: string | null;
    guests: number;
    score: number;
    fit: TourFit;
    stars?: number | null;
  },
): Promise<MarketSuggestion> {
  const result = marketSuggestion(input.fit);
  const comparison = await preferences.tourMarkets(input.tourId);
  result.marketFit.marketSegment =
    comparison.markets.find((m) => m.marketSegment.id === input.marketSegmentId)?.marketSegment ?? null;
  result.crossMarket = comparison.markets
    .filter((m) => m.marketSegment.id !== input.marketSegmentId && m.confidence === 'STRONG')
    .map((m) => ({ marketSegment: m.marketSegment, normalized: m.normalized, groupCount: m.groupCount }));
  if (!input.startDate || !result.risks.length) return result;
  const [items, entities] = await Promise.all([
    repo.items(db, input.tourId),
    preferencesRepository.entities(db, input.tourId),
  ]);
  const handled = new Set<string>();
  // Dietary risks first: a dietary swap must pick a restaurant with the confirmed tag (§9.7, Q6).
  const ordered = [...result.risks].sort(
    (x, y) => Number(y.aspect === 'FOOD_DIETARY') - Number(x.aspect === 'FOOD_DIETARY'),
  );
  for (const risk of ordered) {
    if (!['HOTEL', 'RESTAURANT', 'ATTRACTION'].includes(risk.target.type)) continue;
    const key = `${risk.target.type}:${risk.target.id}`;
    if (handled.has(key)) continue;
    const affected = items.filter(
      (i) =>
        (risk.target.type === 'HOTEL'
          ? i.hotelId
          : risk.target.type === 'RESTAURANT'
            ? i.restaurantId
            : i.attractionId) === risk.target.id,
    );
    const area = affected[0]?.areaId;
    if (!area) continue;
    const text = risk.quotes
      .map((q) => `${q.quote ?? ''} ${q.quoteVi ?? ''}`)
      .join(' ')
      .toLowerCase();
    const dietaryTag =
      risk.aspect !== 'FOOD_DIETARY'
        ? null
        : /halal/.test(text)
          ? 'HALAL'
          : /jain/.test(text)
            ? 'JAIN_OK'
            : /vegan|thuần chay/.test(text)
              ? 'VEGAN_OK'
              : /vegetarian|chay|素/.test(text)
                ? 'VEGETARIAN_OK'
                : null;
    if (risk.aspect === 'FOOD_DIETARY' && !dietaryTag) continue;
    const alternatives = await repo.replacements(
      db,
      input.marketSegmentId,
      risk.target.type,
      area,
      risk.score,
      input.guests,
      dietaryTag,
    );
    for (const alternative of alternatives) {
      // meal_type is free text (SET, BUFFET…); only an explicit meal slot restricts which meals it can serve.
      const mealSlot = alternative.mealType
        ? (({ BREAKFAST: 'B', LUNCH: 'L', DINNER: 'D', B: 'B', L: 'L', D: 'D' } as Record<string, string>)[
            alternative.mealType.toUpperCase()
          ] ?? null)
        : null;
      if (risk.target.type === 'HOTEL') {
        const stars = input.stars ?? affected[0]?.hotelStars;
        if (
          stars !== null &&
          stars !== undefined &&
          (alternative.stars === null || Math.abs(stars - alternative.stars) > 1)
        )
          continue;
      }
      if (alternative.id === risk.target.id || (dietaryTag && !alternative.tags.includes(dietaryTag)))
        continue;
      if (
        affected.some(
          (i) =>
            i.areaId !== area ||
            (risk.target.type === 'RESTAURANT' && mealSlot && i.meals.some((meal) => meal !== mealSlot)),
        )
      )
        continue;
      let priced = true;
      for (const item of affected) {
        const resource = {
          serviceCategory: item.serviceCategory,
          roomTypeId: risk.target.type === 'HOTEL' ? alternative.resourceId : null,
          menuPackageId: risk.target.type === 'RESTAURANT' ? alternative.resourceId : null,
          ticketTypeId: risk.target.type === 'ATTRACTION' ? alternative.resourceId : null,
          vehicleRouteId: null,
          vehicleTypeId: null,
          visaServiceId: null,
        };
        if (
          !(
            await tourQuotationRepository.eligiblePrices(
              db,
              resource,
              addTourDays(input.startDate, item.dayNumber - 1),
              input.marketSegmentId,
            )
          ).length
        ) {
          priced = false;
          break;
        }
      }
      if (!priced) continue;
      const entity = entities.find((e) => e.type === risk.target.type && e.id === risk.target.id);
      if (entity) {
        entity.id = alternative.id;
        entity.name = alternative.name;
      }
      for (const item of affected)
        result.fixes.push({
          op: 'SWAP_RESOURCE',
          day: item.dayNumber,
          from: risk.target,
          to: {
            type: alternative.type,
            id: alternative.id,
            name: alternative.name,
            tags: alternative.tags,
            roomTypeId: alternative.type === 'HOTEL' ? alternative.resourceId : undefined,
            menuPackageId: alternative.type === 'RESTAURANT' ? alternative.resourceId : undefined,
            ticketTypeId: alternative.type === 'ATTRACTION' ? alternative.resourceId : undefined,
          },
          meals: item.meals,
          source: 'MARKET_RISK',
          reason: `${risk.groupCount} đoàn đã phản hồi chưa hài lòng; đề xuất ${alternative.name}`,
          feedbackIds: risk.feedbackIds,
        });
      risk.replaceable = true;
      handled.add(key);
      break;
    }
  }
  if (result.fixes.length) {
    const fixed = await preferences.planFit(input.fit.rootTourId, entities, input.marketSegmentId);
    const before = input.fit.confidence === 'WEAK' ? 0.5 : input.fit.normalized;
    const after = fixed.confidence === 'WEAK' ? 0.5 : fixed.normalized;
    result.scoreIfFixed = Math.round((input.score + 0.15 * (after - before)) * 10000) / 10000;
  }
  return result;
}

export function marketSuggestion(fit: TourFit): MarketSuggestion {
  return {
    marketFit: {
      value: fit.marketFit,
      normalized: fit.normalized,
      confidence: fit.confidence,
      groupCount: fit.groupCount,
    },
    risks: fit.risks.map((r) => ({ ...r })),
    strengths: fit.strengths.map((r) => ({ ...r })),
    crossMarket: [],
    fixes: [],
    scoreIfFixed: null,
    recommendFixed: false,
    citations: [...new Set([...fit.risks, ...fit.strengths].flatMap((r) => r.feedbackIds))],
  };
}
