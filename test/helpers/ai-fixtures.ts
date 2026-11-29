import type { TourRequestExtraction } from '../../src/modules/ai/parse/extraction.schema.js';

/** Kết quả tách mẫu của ví dụ trong spec BE-AIR endpoints §1 (khách Đài Loan, HN–HL–NB). */
export const sampleExtraction = (): TourRequestExtraction => ({
  language: 'zh-TW',
  partner: { nameMention: null, confidence: 0 },
  dates: { startDate: '2027-01-20', endDate: '2027-01-23', flexibleDays: 0, evidence: '1月20–23日' },
  durationDays: 4,
  nights: 3,
  guests: { adults: 30, children: 0, guides: 2, evidence: '30位台灣旅客 + 2位領隊' },
  destinations: [
    { mention: '河內', province: 'Hà Nội', evidence: '河內–下龍灣–寧平' },
    { mention: '下龍灣', province: 'Quảng Ninh', evidence: null },
    { mention: '寧平', province: 'Ninh Bình', evidence: null },
  ],
  hotelStars: 4,
  itinerary: [],
  budget: { amountPerPerson: 180, currency: 'USD', evidence: '預算每人約180美元' },
  market: 'TW',
  dietary: [{ type: 'VEGETARIAN', count: 3, note: null }],
  noShopping: true,
  visaNeeded: null,
  otherRequests: [],
  missing: ['Giờ bay', 'Loại phòng'],
  fieldConfidence: {
    partner: null,
    dates: 0.92,
    guests: 0.97,
    destinations: 0.9,
    hotelStars: 0.9,
    budget: 0.88,
    market: 0.9,
  },
});
