export type PreferenceConfidence = 'WEAK' | 'MODERATE' | 'STRONG';
export interface PreferenceOpinion {
  feedbackId: number;
  quotationId: number;
  marketSegmentId: number | null;
  targetType: string;
  targetId: number;
  aspect: string;
  polarity: number;
  intensity: number;
  weight: number;
  reviewStatus: string;
  controllable: boolean;
  at: Date;
}
export interface PreferenceResponse {
  id: number;
  quotationId: number;
  marketSegmentId: number | null;
}
export interface PreferenceConfig {
  k: number;
  halfLifeDays: number;
  strongGroups: number;
}
export interface PreferenceStat {
  marketSegmentId: number | null;
  targetType: string;
  targetId: number;
  aspect: string;
  groupCount: number;
  effectiveN: number;
  mean: number;
  score: number;
  confidence: PreferenceConfidence;
  topFeedbackIds: number[];
  lastFeedbackAt: Date | null;
}
const entityKey = (o: { targetType: string; targetId: number; aspect: string }) =>
  `${o.targetType}:${o.targetId}:${o.aspect}`;
const avg = (values: number[]) => (values.length ? values.reduce((a, b) => a + b, 0) / values.length : 0);
const groupBy = <T, K>(rows: T[], key: (row: T) => K): Map<K, T[]> => {
  const grouped = new Map<K, T[]>();
  for (const row of rows) {
    const k = key(row);
    const group = grouped.get(k) ?? [];
    group.push(row);
    grouped.set(k, group);
  }
  return grouped;
};
/** One trip contributes at most one observation per market/entity/aspect. */
export function computePreferences(
  opinions: PreferenceOpinion[],
  responses: PreferenceResponse[],
  config: PreferenceConfig,
  today = new Date(),
): PreferenceStat[] {
  const eligible = opinions.filter(
    (o) => o.reviewStatus !== 'REJECTED' && o.controllable && o.aspect !== 'OTHER',
  );
  const byEntity = groupBy(eligible, entityKey);
  const result: PreferenceStat[] = [];
  for (const rows of byEntity.values()) {
    const markets = [...new Set(rows.map((o) => o.marketSegmentId).filter((id) => id !== null))];
    let prior = 0;
    for (const market of [null, ...markets]) {
      const matching = market === null ? rows : rows.filter((o) => o.marketSegmentId === market);
      const groups: { signal: number; decay: number; rows: PreferenceOpinion[]; at: Date }[] = [];
      for (const [quotationId, group] of groupBy(matching, (o) => o.quotationId)) {
        const tripResponses = responses.filter((r) => r.quotationId === quotationId);
        const marketResponses =
          market === null ? tripResponses : tripResponses.filter((r) => r.marketSegmentId === market);
        const mixed = new Set(tripResponses.map((r) => r.marketSegmentId)).size > 1;
        if (market !== null && mixed && marketResponses.length < 3) continue;
        const weights = group.map((o) => o.weight * (o.reviewStatus === 'CONFIRMED' ? 1.5 : 1));
        const polarity =
          group.reduce((sum, o, i) => sum + ((o.polarity * o.intensity) / 3) * weights[i]!, 0) /
          weights.reduce((a, b) => a + b, 0);
        const share = new Set(group.map((o) => o.feedbackId)).size / Math.max(1, marketResponses.length);
        const signal = polarity * (0.5 + 0.5 * Math.min(1, share / 0.3));
        const at = new Date(Math.max(...group.map((o) => o.at.getTime())));
        const decay = 0.5 ** (Math.max(0, today.getTime() - at.getTime()) / 86_400_000 / config.halfLifeDays);
        groups.push({ signal, decay, rows: group, at });
      }
      if (!groups.length) continue;
      const effectiveN = groups.reduce((sum, g) => sum + g.decay, 0);
      const mean = groups.reduce((sum, g) => sum + g.decay * g.signal, 0) / effectiveN;
      const score = market === null ? mean : (effectiveN * mean + config.k * prior) / (effectiveN + config.k);
      if (market === null) prior = score;
      const confidence: PreferenceConfidence =
        groups.length >= config.strongGroups && effectiveN >= 2
          ? 'STRONG'
          : groups.length >= 2
            ? 'MODERATE'
            : 'WEAK';
      result.push({
        marketSegmentId: market,
        targetType: rows[0]!.targetType,
        targetId: rows[0]!.targetId,
        aspect: rows[0]!.aspect,
        groupCount: groups.length,
        effectiveN,
        mean,
        score,
        confidence,
        topFeedbackIds: [
          ...new Set(
            groups
              .sort((a, b) => b.at.getTime() - a.at.getTime())
              .flatMap((g) => g.rows.map((o) => o.feedbackId)),
          ),
        ].slice(0, 5),
        lastFeedbackAt: new Date(Math.max(...groups.map((g) => g.at.getTime()))),
      });
    }
  }
  return result;
}
export interface FitEntity {
  type: string;
  id: number;
  weight: number;
  name?: string;
  dayNumbers?: number[];
}
export function fitFromStats(
  rootTourId: number,
  entities: FitEntity[],
  stats: PreferenceStat[],
  marketSegmentId: number,
  riskThreshold = -0.3,
  /** BE-AIT-12: thị trường gần nhau (prior thứ hai, trước prior toàn thị trường). */
  affinities: { marketSegmentId: number; weight: number }[] = [],
) {
  const local = stats.filter((s) => s.marketSegmentId === marketSegmentId);
  const adjusted = (s: PreferenceStat) =>
    s.confidence === 'WEAK' ? 0 : s.score * (s.confidence === 'MODERATE' ? 0.6 : 1);
  const relevant = (type: string, id: number) =>
    local.filter((s) => s.targetType === type && s.targetId === id);
  const tourStats = relevant('TOUR', rootTourId).filter((s) =>
    ['PACE', 'ROUTE', 'VALUE', 'OVERALL', 'SHOPPING', 'SAFETY'].includes(s.aspect),
  );
  const tourLevel = avg(tourStats.map(adjusted));
  let sum = 0,
    weight = 0;
  for (const entity of entities) {
    const found = relevant(entity.type, entity.id);
    const prior = stats.filter(
      (s) => s.marketSegmentId === null && s.targetType === entity.type && s.targetId === entity.id,
    );
    // Thiếu dữ liệu ở thị trường này: thị trường gần nhau (điểm × trọng số, trung bình), rồi prior toàn thị trường × 0,5.
    const near = affinities.flatMap((a) => {
      const rows = stats.filter(
        (s) =>
          s.marketSegmentId === a.marketSegmentId &&
          s.targetType === entity.type &&
          s.targetId === entity.id &&
          s.confidence !== 'WEAK',
      );
      return rows.length ? [a.weight * avg(rows.map(adjusted))] : [];
    });
    sum +=
      entity.weight *
      (found.length
        ? avg(found.map(adjusted))
        : near.length
          ? avg(near)
          : avg(prior.map((s) => s.score)) * 0.5);
    weight += entity.weight;
  }
  const entityLevel = weight ? sum / weight : 0;
  const used = local.filter((s) =>
    s.targetType === 'TOUR'
      ? s.targetId === rootTourId
      : entities.some((e) => e.type === s.targetType && e.id === s.targetId),
  );
  const confidence: PreferenceConfidence = used.some((s) => s.confidence === 'STRONG')
    ? 'STRONG'
    : used.some((s) => s.confidence === 'MODERATE')
      ? 'MODERATE'
      : 'WEAK';
  const marketFit = Math.max(-1, Math.min(1, 0.4 * tourLevel + 0.6 * entityLevel));
  const evidence = (s: PreferenceStat) => ({
    target: {
      type: s.targetType,
      id: s.targetId,
      name: entities.find((e) => e.type === s.targetType && e.id === s.targetId)?.name ?? '',
    },
    aspect: s.aspect,
    score: s.score,
    groupCount: s.groupCount,
    feedbackIds: s.topFeedbackIds,
    dayNumbers: entities.find((e) => e.type === s.targetType && e.id === s.targetId)?.dayNumbers ?? [],
    replaceable: false,
  });
  return {
    rootTourId,
    marketFit,
    normalized: (marketFit + 1) / 2,
    confidence,
    groupCount: Math.max(0, ...used.map((s) => s.groupCount)),
    tourLevel,
    entityLevel,
    risks: used.filter((s) => s.confidence !== 'WEAK' && s.score <= riskThreshold).map(evidence),
    strengths: used.filter((s) => s.confidence !== 'WEAK' && s.score >= -riskThreshold).map(evidence),
  };
}
