export const OPINION_ASPECTS = [
  'PACE',
  'ROUTE',
  'ATTRACTION',
  'FOOD_TASTE',
  'FOOD_DIETARY',
  'FOOD_QUALITY',
  'HOTEL_QUALITY',
  'HOTEL_LOCATION',
  'TRANSPORT',
  'SHOPPING',
  'GUIDE',
  'VALUE',
  'SAFETY',
  'OVERALL',
  'OTHER',
] as const;
export type OpinionAspect = (typeof OPINION_ASPECTS)[number];
