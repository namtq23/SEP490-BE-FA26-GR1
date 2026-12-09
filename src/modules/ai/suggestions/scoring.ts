/** Trọng số điểm có thể giải thích (spec BE-AIR §6.3) — BE tính, model không đổi được. */
export const WEIGHTS = { area: 0.35, days: 0.15, stars: 0.1, market: 0.15, semantic: 0.25 } as const;
export const AIT_WEIGHTS = {
  area: 0.3,
  days: 0.15,
  stars: 0.1,
  market: 0.1,
  semantic: 0.2,
  feedback: 0.15,
} as const;

export type ScoreParts = Record<keyof typeof WEIGHTS, number> & { feedback?: number };

export interface RequestProfile {
  areaIds: number[];
  /** Số ngày của chuyến (đêm + 1); null = chưa rõ. */
  durationDays: number | null;
  /** Số sao KS yêu cầu; null = không yêu cầu. */
  stars: number | null;
  marketSegmentId: number | null;
}

export interface CandidateProfile {
  areaIds: number[];
  durationDays: number;
  /** Số sao các KS trong tour (rỗng = tour chưa gắn KS). */
  hotelStars: number[];
  /** Số lần chốt theo phân khúc + lần chốt gần nhất. */
  markets: Record<string, { count: number; lastConfirmedAt: string | null }>;
  /** Cosine tốt nhất giữa câu truy vấn và tài liệu của tour (0 nếu chưa nhúng). */
  semantic: number;
}

const round = (n: number, d = 4) => Math.round(n * 10 ** d) / 10 ** d;
const clamp01 = (n: number) => Math.min(1, Math.max(0, n));
/** Không biết thì cho nửa điểm — không thưởng, không phạt. */
const UNKNOWN = 0.5;
/** Mỗi năm kể từ lần chốt gần nhất, điểm thị trường giảm một nửa. */
const MARKET_HALF_LIFE_DAYS = 365;
/** Chốt 3 lần trở lên cùng thị trường là đủ điểm. */
const MARKET_FULL_COUNT = 3;

export function jaccard(a: number[], b: number[]) {
  const A = new Set(a);
  const B = new Set(b);
  const inter = [...A].filter((x) => B.has(x)).length;
  const union = new Set([...A, ...B]).size;
  return union ? inter / union : 0;
}

export function daysScore(request: number | null, tour: number) {
  if (request === null) return UNKNOWN;
  const diff = Math.abs(request - tour);
  return diff === 0 ? 1 : diff === 1 ? 0.5 : 0;
}

export function starsScore(request: number | null, hotelStars: number[]) {
  if (request === null || !hotelStars.length) return UNKNOWN;
  return Math.max(...hotelStars.map((s) => clamp01(1 - 0.5 * Math.abs(s - request))));
}

export function marketScore(
  segmentId: number | null,
  markets: CandidateProfile['markets'],
  today: Date = new Date(),
) {
  if (segmentId === null) return 0;
  const m = markets[String(segmentId)];
  if (!m?.count) return 0;
  const ageDays = m.lastConfirmedAt
    ? Math.max(0, (today.getTime() - Date.parse(m.lastConfirmedAt)) / 86_400_000)
    : 0;
  return clamp01(Math.min(1, m.count / MARKET_FULL_COUNT) * 0.5 ** (ageDays / MARKET_HALF_LIFE_DAYS));
}

export function scoreCandidate(req: RequestProfile, c: CandidateProfile, today?: Date, feedback?: number) {
  const parts: ScoreParts = {
    area: round(jaccard(req.areaIds, c.areaIds)),
    days: daysScore(req.durationDays, c.durationDays),
    stars: round(starsScore(req.stars, c.hotelStars)),
    market: round(marketScore(req.marketSegmentId, c.markets, today)),
    semantic: round(clamp01(c.semantic)),
  };
  if (feedback !== undefined) parts.feedback = round(clamp01(feedback));
  const weights = feedback === undefined ? WEIGHTS : AIT_WEIGHTS;
  const score = round(
    Object.entries(weights).reduce(
      (s, [k, weight]) => s + weight * (parts[k as keyof ScoreParts] ?? UNKNOWN),
      0,
    ),
  );
  return { score, parts };
}

/** Giá ước tính so với ngân sách khách (±5% vẫn tính là vừa). Chỉ so khi cùng tiền tệ. */
export const BUDGET_TOLERANCE = 0.05;
export function budgetFit(
  price: number | null,
  budget: number | null,
  sameCurrency: boolean,
  missingPriceCount = 0,
) {
  if (price === null || budget === null || !sameCurrency) return { withinBudget: null, budgetGap: null };
  const within = price <= budget * (1 + BUDGET_TOLERANCE);
  return {
    // Còn dòng thiếu giá thì giá tính được chỉ là mức sàn: chỉ khẳng định được "vượt", không khẳng định "vừa".
    withinBudget: within && missingPriceCount > 0 ? null : within,
    budgetGap: round(price - budget, 2),
  };
}
