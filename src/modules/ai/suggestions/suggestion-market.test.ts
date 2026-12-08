import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Executor } from '../../../db/database.js';
import type { createPreferencesService } from '../ait/preferences.service.js';
import { preferencesRepository } from '../ait/preferences.repository.js';
import { suggestionMarketRepository } from './suggestion-market.repository.js';
import { tourQuotationRepository } from '../../tours/tour-quotation.repository.js';
import { enrichMarketSuggestion, type TourFit } from './suggestion-market.js';
vi.mock('./suggestion-market.repository.js', () => ({
  suggestionMarketRepository: { items: vi.fn(), replacements: vi.fn() },
}));
vi.mock('../ait/preferences.repository.js', () => ({ preferencesRepository: { entities: vi.fn() } }));
vi.mock('../../tours/tour-quotation.repository.js', () => ({
  tourQuotationRepository: { eligiblePrices: vi.fn() },
}));
const fit: TourFit = {
  rootTourId: 1,
  marketFit: -0.6,
  normalized: 0.2,
  confidence: 'STRONG',
  groupCount: 3,
  tourLevel: 0,
  entityLevel: -1,
  risks: [
    {
      target: { type: 'RESTAURANT', id: 7, name: 'Seafood' },
      aspect: 'FOOD_DIETARY',
      score: -0.8,
      groupCount: 3,
      feedbackIds: [812],
      dayNumbers: [2, 3],
      replaceable: false,
      quotes: [
        {
          feedbackId: 812,
          quotationId: 44,
          quotationNumber: 'BG44',
          at: new Date(),
          quote: 'no vegetarian food',
          quoteVi: null,
        },
      ],
    },
  ],
  strengths: [],
};
const db = {} as Executor;
const preferences = { tourMarkets: vi.fn(), planFit: vi.fn() } as unknown as ReturnType<
  typeof createPreferencesService
>;
const input = () => ({
  tourId: 1,
  marketSegmentId: 1,
  startDate: '2027-02-01',
  guests: 25,
  score: 0.6,
  fit: structuredClone(fit),
});
describe('market suggestion enrichment', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    vi.mocked(preferences.tourMarkets).mockResolvedValue({
      tourId: 1,
      rootTourId: 1,
      markets: [
        { ...fit, marketSegment: { id: 1, name: 'India' } },
        { ...fit, marketFit: 0.6, normalized: 0.8, marketSegment: { id: 2, name: 'China' } },
        { ...fit, confidence: 'WEAK', marketSegment: { id: 3, name: 'Korea' } },
      ],
    });
    vi.mocked(preferences.planFit).mockResolvedValue({ ...fit, marketFit: 0, normalized: 0.5, risks: [] });
    vi.mocked(preferencesRepository.entities).mockResolvedValue([{ type: 'RESTAURANT', id: 7, weight: 2 }]);
    vi.mocked(suggestionMarketRepository.items).mockResolvedValue(
      [2, 3].map((dayNumber) => ({
        dayNumber,
        areaId: 17,
        itemId: dayNumber,
        serviceCategory: 'DINING',
        meals: ['L'],
        roomTypeId: null,
        menuPackageId: 70,
        ticketTypeId: null,
        vehicleRouteId: null,
        vehicleTypeId: null,
        hotelId: null,
        hotelStars: null,
        restaurantId: 7,
        mealType: 'L',
        attractionId: null,
      })),
    );
    vi.mocked(suggestionMarketRepository.replacements).mockResolvedValue([
      {
        type: 'RESTAURANT',
        id: 12,
        resourceId: 120,
        name: 'Vegetarian',
        areaId: 17,
        stars: null,
        minimumGuests: 10,
        mealType: 'L',
        score: 0.5,
        tags: ['VEGETARIAN_OK'],
      },
    ]);
    vi.mocked(tourQuotationRepository.eligiblePrices).mockResolvedValue([{}] as never);
  });
  it('returns only other markets with strong evidence', async () => {
    const result = await enrichMarketSuggestion(db, preferences, { ...input(), startDate: null });
    expect(result.crossMarket.map((m) => m.marketSegment.id)).toEqual([2]);
    expect(result.fixes).toEqual([]);
  });
  it('replaces all uses and verifies prices for every affected date', async () => {
    const request = input();
    const result = await enrichMarketSuggestion(db, preferences, request);
    expect(result.fixes).toHaveLength(2);
    expect(result.scoreIfFixed).toBe(0.645);
    expect(result.risks[0]?.replaceable).toBe(true);
    expect(request.fit.risks[0]?.replaceable).toBe(false);
    expect(tourQuotationRepository.eligiblePrices).toHaveBeenNthCalledWith(
      2,
      db,
      expect.anything(),
      '2027-02-03',
      1,
    );
  });
  it('does not advertise a fix when one affected day has no active price', async () => {
    vi.mocked(tourQuotationRepository.eligiblePrices)
      .mockResolvedValueOnce([{}] as never)
      .mockResolvedValueOnce([]);
    const result = await enrichMarketSuggestion(db, preferences, input());
    expect(result.fixes).toEqual([]);
    expect(result.scoreIfFixed).toBeNull();
  });
  it('does not use unconfirmed or incompatible dietary tags', async () => {
    vi.mocked(suggestionMarketRepository.replacements).mockResolvedValue([
      {
        type: 'RESTAURANT',
        id: 12,
        resourceId: 120,
        name: 'Halal only',
        areaId: 17,
        stars: null,
        minimumGuests: null,
        mealType: 'L',
        score: 0.5,
        tags: ['HALAL'],
      },
    ]);
    expect((await enrichMarketSuggestion(db, preferences, input())).fixes).toEqual([]);
    expect(tourQuotationRepository.eligiblePrices).not.toHaveBeenCalled();
  });
});
