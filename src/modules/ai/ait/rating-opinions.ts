export interface RatingTarget {
  type: string;
  id: number;
}
/** Ratings have total base weight .5 regardless of the number of targets. */
export function ratingOpinions(rating: number, criterion: string, targets: RatingTarget[]) {
  if (!Number.isInteger(rating) || rating < 1 || rating > 5 || !targets.length) return [];
  const aspect: Record<string, string> = {
    HOTEL: 'HOTEL_QUALITY',
    MEAL: 'FOOD_QUALITY',
    TRANSPORT: 'TRANSPORT',
    ITINERARY: 'ROUTE',
    VALUE: 'VALUE',
    OVERALL: 'OVERALL',
    SAFETY: 'SAFETY',
    GUIDE: 'GUIDE',
  };
  if (!aspect[criterion]) return [];
  return targets.map((target) => ({
    origin: 'RATING' as const,
    aspect: aspect[criterion]!,
    polarity: rating < 3 ? -1 : rating > 3 ? 1 : 0,
    intensity: rating === 1 || rating === 5 ? 3 : rating === 3 ? 1 : 2,
    weight: 0.5 / targets.length,
    targetType: target.type,
    targetId: target.id,
  }));
}
