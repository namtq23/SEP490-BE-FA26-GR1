import type { Kysely } from 'kysely';
import type { DB } from '../../../db/database.js';
import type { TxRunner } from '../../../db/transaction.js';
import { NotFoundError } from '../../../shared/errors/index.js';
import { redact } from '../redact.js';
import { computePreferences, fitFromStats, type FitEntity, type PreferenceStat } from './preferences.js';
import { preferencesRepository as repo } from './preferences.repository.js';
import { marketAffinityRepository } from './market-affinity.repository.js';
export type TourFit = ReturnType<typeof fitFromStats>;
type Evidence = Awaited<ReturnType<typeof repo.evidence>>[number];
const cleanEvidence = (q: Evidence) => ({
  feedbackId: q.feedbackId,
  quotationId: q.quotationId,
  quotationNumber: q.quotationNumber,
  at: q.at,
  quote: q.quote ? redact(q.quote, { names: q.respondentName ? [q.respondentName] : [] }).text : null,
  quoteVi: q.quoteVi ? redact(q.quoteVi, { names: q.respondentName ? [q.respondentName] : [] }).text : null,
});
const matchesEvidence = (q: Evidence, type: string, id: number, aspect: string) =>
  q.aspect === aspect &&
  q.targetType === type &&
  (type === 'TOUR' ? (q.rootTourId ?? q.targetId) === id : q.targetId === id);
export interface InsightQuery {
  marketSegmentId?: number;
  targetType?: string;
  targetId?: number;
  tourId?: number;
  areaId?: number;
  aspect?: string;
  minConfidence?: string;
  limit?: number;
}
/** Keys touched by one trip: its current opinions, its tour's entities and its root tour. */
async function tripTargets(
  db: Kysely<DB>,
  quotationId: number,
  opinions: { quotationId: number; targetType: string; targetId: number }[],
) {
  const map = new Map<string, { type: string; id: number }>();
  const add = (type: string, id: number) => map.set(`${type}:${id}`, { type, id });
  for (const o of opinions) if (o.quotationId === quotationId) add(o.targetType, o.targetId);
  const tourId = await repo.quotationTour(db, quotationId);
  if (tourId) {
    for (const e of await repo.entities(db, tourId)) add(e.type, e.id);
    const root = await repo.rootTour(db, tourId);
    if (root) add('TOUR', root.rootTourId);
  }
  return [...map.values()];
}

export function createPreferencesService(deps: { db: Kysely<DB>; runInTx: TxRunner }) {
  const stats = async () => (await repo.stats(deps.db)) as PreferenceStat[];
  const enrich = async (fit: TourFit) => {
    const evidence = await repo.evidence(deps.db, [
      ...new Set([...fit.risks, ...fit.strengths].flatMap((r) => r.feedbackIds)),
    ]);
    const attach = (risk: TourFit['risks'][number]) => ({
      ...risk,
      quotes: evidence
        .filter(
          (q) =>
            risk.feedbackIds.includes(q.feedbackId) &&
            matchesEvidence(q, risk.target.type, risk.target.id, risk.aspect),
        )
        .slice(0, 2)
        .map(cleanEvidence),
    });
    return { ...fit, risks: fit.risks.map(attach), strengths: fit.strengths.map(attach) };
  };
  return {
    /**
     * Without quotationId: full recompute (nightly, §7.7). With quotationId: incremental — only keys of
     * entities in that trip (and its root tour). Each key still uses all its opinions, so the prior across
     * markets stays exact.
     */
    async recompute(actorId: number, quotationId?: number) {
      return deps.runInTx(actorId, async (trx) => {
        const { opinions, responses, params } = await repo.inputs(trx);
        const param = (key: string, fallback: number) =>
          params.find((p) => p.code === key)?.value ?? fallback;
        const config = {
          k: param('AIT_PREF_K', 2),
          halfLifeDays: param('AIT_PREF_HALF_LIFE_DAYS', 365),
          strongGroups: param('AIT_PREF_STRONG_GROUPS', 3),
        };
        if (quotationId === undefined) {
          const rows = computePreferences(opinions, responses, config);
          await repo.replace(trx, rows);
          return rows.length;
        }
        const targets = await tripTargets(trx, quotationId, opinions);
        const keys = new Set(targets.map((t) => `${t.type}:${t.id}`));
        const rows = computePreferences(
          opinions.filter((o) => keys.has(`${o.targetType}:${o.targetId}`)),
          responses,
          config,
        );
        await repo.replaceTargets(trx, targets, rows);
        return rows.length;
      });
    },
    async planFit(rootTourId: number, entities: FitEntity[], marketSegmentId: number) {
      return enrich(
        fitFromStats(
          rootTourId,
          entities,
          await stats(),
          marketSegmentId,
          await repo.riskThreshold(deps.db),
          await marketAffinityRepository.forMarket(deps.db, marketSegmentId),
        ),
      );
    },
    async tourFit(tourId: number, marketSegmentId: number) {
      const root = await repo.rootTour(deps.db, tourId);
      if (!root) throw new NotFoundError('lịch trình', tourId);
      return enrich(
        fitFromStats(
          root.rootTourId,
          await repo.entities(deps.db, tourId),
          await stats(),
          marketSegmentId,
          await repo.riskThreshold(deps.db),
          await marketAffinityRepository.forMarket(deps.db, marketSegmentId),
        ),
      );
    },
    async tourMarkets(tourId: number) {
      const root = await repo.rootTour(deps.db, tourId);
      if (!root) throw new NotFoundError('lịch trình', tourId);
      const [entities, rows, markets] = await Promise.all([
        repo.entities(deps.db, tourId),
        stats(),
        repo.markets(deps.db),
      ]);
      const threshold = await repo.riskThreshold(deps.db);
      const fits = await Promise.all(
        markets.map(async (marketSegment) => ({
          marketSegment,
          ...(await enrich(
            fitFromStats(
              root.rootTourId,
              entities,
              rows,
              marketSegment.id,
              threshold,
              await marketAffinityRepository.forMarket(deps.db, marketSegment.id),
            ),
          )),
        })),
      );
      return { tourId, rootTourId: root.rootTourId, markets: fits };
    },
    async insights(query: InsightQuery) {
      let rows = await stats();
      const all = rows;
      const [markets, tourTargets, areaTargets] = await Promise.all([
        repo.markets(deps.db),
        query.tourId ? repo.entities(deps.db, query.tourId) : [],
        query.areaId ? repo.areaTargets(deps.db, query.areaId) : [],
      ]);
      const root = query.tourId ? await repo.rootTour(deps.db, query.tourId) : null;
      const levels: Record<string, number> = { WEAK: 0, MODERATE: 1, STRONG: 2 };
      rows = rows
        .filter(
          (r) =>
            r.marketSegmentId !== null &&
            (query.marketSegmentId === undefined || r.marketSegmentId === query.marketSegmentId) &&
            (!query.targetType || r.targetType === query.targetType) &&
            (!query.targetId || r.targetId === query.targetId) &&
            (!query.aspect || r.aspect === query.aspect) &&
            (levels[r.confidence] ?? 0) >= (levels[query.minConfidence ?? 'MODERATE'] ?? 1) &&
            (!query.tourId ||
              (r.targetType === 'TOUR' && r.targetId === root?.rootTourId) ||
              tourTargets.some((e) => e.type === r.targetType && e.id === r.targetId)) &&
            (!query.areaId || areaTargets.some((e) => e.type === r.targetType && e.id === r.targetId)),
        )
        .slice(0, query.limit ?? 50);
      const nameMap = new Map<string, string>();
      for (const type of new Set(rows.map((r) => r.targetType)))
        for (const target of await repo.targetNames(
          deps.db,
          type,
          rows.filter((r) => r.targetType === type).map((r) => r.targetId),
        ))
          nameMap.set(`${type}:${target.id}`, target.name);
      const evidence = await repo.evidence(deps.db, [...new Set(rows.flatMap((r) => r.topFeedbackIds))]);
      return {
        computedAt: all.length
          ? new Date(
              Math.max(
                ...all.map((r) =>
                  new Date((r as PreferenceStat & { computedAt: Date }).computedAt).getTime(),
                ),
              ),
            )
          : null,
        items: rows.map((r) => ({
          ...r,
          marketSegment: markets.find((m) => m.id === r.marketSegmentId) ?? {
            id: r.marketSegmentId,
            name: '',
          },
          target: {
            type: r.targetType,
            id: r.targetId,
            name: nameMap.get(`${r.targetType}:${r.targetId}`) ?? '',
          },
          quotes: evidence
            .filter(
              (q) =>
                r.topFeedbackIds.includes(q.feedbackId) &&
                matchesEvidence(q, r.targetType, r.targetId, r.aspect),
            )
            .slice(0, 2)
            .map(cleanEvidence),
        })),
      };
    },
  };
}
