import type { Kysely } from 'kysely';
import type { DB } from '../../../db/database.js';
import type { TxRunner } from '../../../db/transaction.js';
import { BusinessRuleError, NotFoundError } from '../../../shared/errors/index.js';
import type { TourPriceEstimateService } from '../../tours/tour-price-estimate.service.js';
import type { AiCore } from '../ai-core.js';
import type { KnowledgeService } from '../knowledge.service.js';
import type { KnowledgeSource } from '../knowledge.types.js';
import { candidatesRepository as cands, type CandidateRow } from './candidates.repository.js';
import { scoreCandidate, type CandidateProfile } from './scoring.js';
import { estimateCandidates } from './suggestion-estimates.js';
import { writeReasons } from './suggestion-reasons.js';
import { toResponse, type Budget } from './suggestion-response.js';
import { describeRequest, requestDuration, tourFacts } from './suggestion-text.js';
import { enrichMarketSuggestion, type MarketSuggestion, type TourFit } from './suggestion-market.js';
import type { createPreferencesService } from '../ait/preferences.service.js';
import {
  suggestionsRepository as repo,
  type StoredMeta,
  type SuggestionRow,
} from './suggestions.repository.js';

const POOL = 10;
const ESTIMATED = 5;

export interface SuggestionsDeps {
  db: Kysely<DB>;
  runInTx: TxRunner;
  core: Pick<AiCore, 'assertEnabled' | 'callModel'>;
  knowledge: Pick<KnowledgeService, 'search'>;
  estimator: Pick<TourPriceEstimateService, 'estimate'>;
  templateSource: Pick<KnowledgeSource, 'build'>;
  now?: () => Date;
  marketPreferences?: ReturnType<typeof createPreferencesService>;
}

/**
 * BE-AIR-07 — gợi ý chuyến giống (spec §6.3): lọc SQL → tìm lai → điểm 5 phần do BE tính → giá/khách do engine
 * (top 5) → model chỉ viết lý do/khác biệt (top `limit`) → lưu tour_request_suggestion (7 ngày, theo phiên bản).
 */
export function createSuggestionsService(deps: SuggestionsDeps) {
  const { db } = deps;
  const now = deps.now ?? (() => new Date());

  async function load(id: number) {
    const req = await repo.request(db, id);
    if (!req) throw new NotFoundError('yêu cầu tour', id);
    return req;
  }

  type Request = Awaited<ReturnType<typeof load>>;
  const budgetOf = (r: Request): Budget => ({
    amount: r.budgetPerPerson === null ? null : Number(r.budgetPerPerson),
    currency: r.budgetCurrency ?? 'USD',
  });

  async function compute(userId: number, req: Request, limit: number) {
    deps.core.assertEnabled();
    const areaIds = await repo.requestAreaIds(db, req.id);
    if (!areaIds.length)
      throw new BusinessRuleError('Yêu cầu chưa có tỉnh/thành: thêm khu vực để gợi ý chuyến.');
    const durationDays = requestDuration(req);
    const templates = await cands.templates(db, areaIds, durationDays);
    if (!templates.length) return [];

    const confirmed = await cands.confirmed(
      db,
      templates.map((t) => t.id),
    );
    const [areas, segment, tier] = await Promise.all([
      cands.areaNames(db, areaIds),
      req.marketSegmentId ? cands.segmentName(db, req.marketSegmentId) : undefined,
      req.starTierId ? cands.tierStars(db, req.starTierId) : undefined,
    ]);
    const extraction = (req.extraction ?? {}) as { otherRequests?: unknown };
    const requestText = describeRequest({
      durationDays,
      areaNames: areaIds.map((a) => areas.find((x) => x.id === a)?.name ?? '').filter(Boolean),
      stars: tier?.stars ?? null,
      marketName: segment?.name ?? null,
      guests: (req.adultCount ?? 0) + (req.childCount ?? 0),
      requirements: req.requirements,
      otherRequests: Array.isArray(extraction.otherRequests) ? extraction.otherRequests.map(String) : [],
    });

    // Tìm lai trong tài liệu của các ứng viên (tour mẫu + chương trình đã chốt nhân từ chúng).
    const programOf = new Map(confirmed.map((c) => [c.quotationId, c.templateId]));
    const byId = new Map(templates.map((t) => [t.id, t]));
    const hits = await deps.knowledge.search({
      query: requestText,
      sourceTypes: ['TOUR_TEMPLATE', 'QUOTATION_PROGRAM'],
      sourceIds: [...templates.map((t) => t.id), ...programOf.keys()],
      k: 30,
      userId,
      requestRef: `tour_request:${req.id}`,
    });
    const semantic = new Map<number, { cosine: number; kind: StoredMeta['kind'] }>();
    for (const h of hits) {
      const templateId = h.sourceType === 'TOUR_TEMPLATE' ? h.sourceId : programOf.get(h.sourceId);
      if (!templateId || !byId.has(templateId)) continue;
      const cur = semantic.get(templateId);
      const cosine = h.cosine ?? 0;
      const kind = h.sourceType === 'TOUR_TEMPLATE' ? 'TEMPLATE' : 'CONFIRMED_PROGRAM';
      if (!cur || cosine > cur.cosine) semantic.set(templateId, { cosine, kind });
    }
    const pool: CandidateRow[] = [...semantic.keys()].map((id) => byId.get(id)!);
    for (const t of templates) if (pool.length < POOL && !semantic.has(t.id)) pool.push(t);

    const today = now();
    const fits = new Map<number, TourFit>();
    if (deps.marketPreferences && req.marketSegmentId) {
      await Promise.all(
        pool.slice(0, POOL).map(async (t) => {
          fits.set(t.id, await deps.marketPreferences!.tourFit(t.id, req.marketSegmentId!));
        }),
      );
    }
    const rankedPool = pool
      .slice(0, POOL)
      .map((t) => {
        const markets: CandidateProfile['markets'] = {};
        for (const c of confirmed.filter((c) => c.templateId === t.id)) {
          const m = (markets[c.marketSegmentId] ??= { count: 0, lastConfirmedAt: null });
          m.count++;
          if (c.confirmedAt && (!m.lastConfirmedAt || c.confirmedAt > m.lastConfirmedAt))
            m.lastConfirmedAt = c.confirmedAt;
        }
        const s = scoreCandidate(
          { areaIds, durationDays, stars: tier?.stars ?? null, marketSegmentId: req.marketSegmentId },
          { ...t, markets, semantic: semantic.get(t.id)?.cosine ?? 0 },
          today,
          deps.marketPreferences
            ? fits.get(t.id)?.confidence === 'WEAK'
              ? 0.5
              : (fits.get(t.id)?.normalized ?? 0.5)
            : undefined,
        );
        return {
          t,
          ...s,
          kind: semantic.get(t.id)?.kind ?? ('TEMPLATE' as const),
          confirmedCount: confirmed.filter((c) => c.templateId === t.id).length,
        };
      })
      .sort((a, b) => b.score - a.score || a.t.id - b.t.id);
    const marketDetails = new Map<number, MarketSuggestion>();
    if (deps.marketPreferences && req.marketSegmentId) {
      await Promise.all(
        rankedPool.map(async (candidate) => {
          const fit = fits.get(candidate.t.id);
          if (!fit) return;
          marketDetails.set(
            candidate.t.id,
            await enrichMarketSuggestion(db, deps.marketPreferences!, {
              tourId: candidate.t.id,
              marketSegmentId: req.marketSegmentId!,
              startDate: req.startDate,
              guests: (req.adultCount ?? 0) + (req.childCount ?? 0),
              score: candidate.score,
              fit,
            }),
          );
        }),
      );
    }
    const cutoff = rankedPool[Math.min(2, rankedPool.length - 1)]?.score ?? 0;
    const ranked = rankedPool.filter((candidate, index) => {
      const detail = marketDetails.get(candidate.t.id);
      if (
        detail?.scoreIfFixed !== null &&
        detail?.scoreIfFixed !== undefined &&
        detail.scoreIfFixed >= cutoff
      ) {
        detail.recommendFixed = true;
        return true;
      }
      return index < Math.max(limit, 1);
    });

    const estimates = await estimateCandidates(
      deps.estimator,
      userId,
      req,
      ranked.slice(0, ESTIMATED).map((c) => c.t.id),
    );
    // Tên mọi tỉnh của yêu cầu + tour được chọn → khác biệt có cấu trúc BE tính sẵn, model chỉ diễn đạt.
    const allAreas = [...new Set([...areaIds, ...ranked.flatMap((c) => c.t.areaIds)])];
    const nameById = new Map((await cands.areaNames(db, allAreas)).map((a) => [a.id, a.name]));
    const asked = { areaIds, durationDays, stars: tier?.stars ?? null };
    const reasons = await writeReasons(
      { db, core: deps.core, templateSource: deps.templateSource },
      {
        userId,
        requestId: req.id,
        request: requestText,
        tours: ranked.map((c) => ({
          id: c.t.id,
          facts: tourFacts(asked, c.t, (id) => nameById.get(id) ?? `#${id}`),
          marketEvidence: marketDetails.get(c.t.id),
        })),
      },
    );
    return ranked.map<SuggestionRow>((c, i) => {
      const e = estimates.get(c.t.id);
      return {
        tourId: c.t.id,
        rank: i + 1,
        score: c.score,
        scoreParts: {
          ...c.parts,
          meta: {
            name: c.t.name,
            kind: c.kind,
            confirmedCount: c.confirmedCount,
            currency: e?.estimate?.currency ?? null,
            paying: e?.estimate?.paying ?? null,
            foc: e?.estimate?.foc ?? null,
            estimateError: e?.error ?? (e ? null : 'Chưa ước tính'),
          },
        },
        estimatedPricePerPerson: e?.estimate?.pricePerPerson ?? null,
        missingPriceCount: e?.estimate?.missingPriceCount ?? 0,
        reason: reasons.get(c.t.id)?.reason ?? null,
        differences: reasons.get(c.t.id)?.differences ?? [],
        ...(marketDetails.has(c.t.id)
          ? {
              marketFit: marketDetails.get(c.t.id)!,
              marketNote: reasons.get(c.t.id)?.marketNote ?? null,
            }
          : {}),
      };
    });
  }

  return {
    async suggest(userId: number, requestId: number, opts: { refresh?: boolean; limit?: number } = {}) {
      const limit = opts.limit ?? 3;
      const req = await load(requestId);
      if (!opts.refresh) {
        const cached = deps.marketPreferences
          ? await repo.cached(db, requestId, req.updatedAt, true)
          : await repo.cached(db, requestId, req.updatedAt);
        if (cached.length && (!deps.marketPreferences || cached.every((r) => r.marketFit)))
          return toResponse(now(), requestId, cached.slice(0, limit), budgetOf(req));
      }
      const rows = await compute(userId, req, limit);
      await deps.runInTx(userId, (trx) => repo.replace(trx, requestId, req.updatedAt, rows));
      const saved = deps.marketPreferences
        ? await repo.cached(db, requestId, req.updatedAt, true)
        : await repo.cached(db, requestId, req.updatedAt);
      return toResponse(now(), requestId, saved, budgetOf(req));
    },
    async saved(requestId: number) {
      const req = await load(requestId);
      const rows = deps.marketPreferences
        ? await repo.cached(db, requestId, req.updatedAt, true)
        : await repo.cached(db, requestId, req.updatedAt);
      return toResponse(now(), requestId, rows, budgetOf(req));
    },
    accept: (userId: number, requestId: number, tourId: number) =>
      deps.runInTx(userId, async (trx) => {
        if (!(await repo.accept(trx, requestId, tourId))) throw new NotFoundError('gợi ý tour', tourId);
      }),
  };
}

export type SuggestionsService = ReturnType<typeof createSuggestionsService>;
