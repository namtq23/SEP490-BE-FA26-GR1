import type { z } from 'zod';
import type { Insertable, Kysely } from 'kysely';
import type { DB } from '../../../db/database.js';
import type { FeedbackOpinion } from '../../../db/generated/db.js';
import type { TxRunner } from '../../../db/transaction.js';
import { BusinessRuleError, NotFoundError } from '../../../shared/errors/index.js';
import type { AiCore } from '../ai-core.js';
import { redact } from '../redact.js';
import { normalizeNationality, marketForCountry } from './nationality-map.js';
import { ratingOpinions } from './rating-opinions.js';
import { createPreferencesService } from './preferences.service.js';
import { buildOpinionContext, OPINION_PROMPT_V1, validateOpinion } from './opinions-context.js';
import { opinionsRepository as repo } from './opinions.repository.js';
import {
  FeedbackOpinionExtractionSchema,
  type BulkReviewOpinionSchema,
  type ReviewOpinionSchema,
} from './opinions.schemas.js';
import { serviceTagsRepository } from './service-tags.repository.js';

export function createOpinionsService(deps: {
  db: Kysely<DB>;
  runInTx: TxRunner;
  core: Pick<AiCore, 'callModel' | 'chatModel'>;
  model?: string;
  warn?: (data: object, message: string) => void;
}) {
  const { db, runInTx } = deps;
  async function context(quotationId: number) {
    const q = await repo.quotation(db, quotationId);
    if (!q) throw new NotFoundError('báo giá', quotationId);
    const items = await repo.contextItems(db, q.tourId);
    return {
      q,
      context: buildOpinionContext(
        { id: q.tourId, name: q.name },
        items.map((i) => ({ ...i, meals: i.meals ?? [] })),
      ),
    };
  }
  return {
    async extract(quotationId: number) {
      const { q, context: trip } = await context(quotationId);
      const [feedback, markets, countries, lineage] = await Promise.all([
        repo.feedback(db, quotationId),
        repo.markets(db),
        repo.countries(db),
        repo.lineage(db, q.code),
      ]);
      if (!feedback.length) return { extracted: 0 };
      const ratings = await repo.ratings(
        db,
        feedback.map((f) => f.id),
      );
      const rows: Insertable<FeedbackOpinion>[] = [];
      const empty = {
        isMixed: false,
        dayNumber: null,
        controllable: true,
        quote: null,
        quoteVi: null,
        language: null,
        confidence: null,
        extractionVersion: null,
        reviewedBy: null,
        reviewedAt: null,
      };
      const resolved = new Map<number, { countryCode: string | null; marketSegmentId: number | null }>();
      const names = feedback.map((f) => f.respondentName ?? '').filter(Boolean);
      const sources = new Map(
        feedback.map((f) => [
          f.id,
          redact([f.bestComment, f.improveComment].filter(Boolean).join('\n'), { names }).text,
        ]),
      );
      for (const f of feedback) {
        const countryCode = normalizeNationality(f.nationality, countries);
        resolved.set(f.id, {
          countryCode,
          marketSegmentId: marketForCountry(countryCode, markets, q.marketSegmentId),
        });
      }
      for (let offset = 0; offset < feedback.length; offset += 25) {
        const batch = feedback.slice(offset, offset + 25);
        const nonempty = batch.filter((f) => !!sources.get(f.id));
        if (!nonempty.length) continue;
        const response = await deps.core.callModel({
          feature: 'AIT_OPINION',
          userId: null,
          requestRef: `quotation:${quotationId}`,
          schemaName: 'FeedbackOpinionExtraction',
          schema: FeedbackOpinionExtractionSchema,
          ...(deps.model ? { model: deps.model } : {}),
          system: OPINION_PROMPT_V1,
          user: `${redact(trip.text, { names }).text}\n${nonempty.map((f) => `<<<FEEDBACK id=${f.id} nationality=${redact(f.nationality ?? '', { names }).text}>>>\n${sources.get(f.id)}\n<<<END_FEEDBACK>>>`).join('\n')}`,
        });
        const seen = new Set<number>();
        for (const r of response.responses) {
          if (!nonempty.some((f) => f.id === r.feedbackId) || seen.has(r.feedbackId)) continue;
          seen.add(r.feedbackId);
          const market = resolved.get(r.feedbackId)!;
          if (!market.countryCode && r.countryCode && countries.some((c) => c.code === r.countryCode)) {
            market.countryCode = r.countryCode;
            market.marketSegmentId = marketForCountry(r.countryCode, markets, q.marketSegmentId);
          }
          for (const o of r.opinions) {
            const error = validateOpinion(o, sources.get(r.feedbackId)!, trip);
            if (error) {
              deps.warn?.({ feedbackId: r.feedbackId, reason: error }, 'Bỏ ý kiến không hợp lệ');
              continue;
            }
            const target = o.targetRef ? trip.refs[o.targetRef] : null;
            rows.push({
              ...empty,
              feedbackId: r.feedbackId,
              quotationId,
              ...lineage,
              marketSegmentId: market.marketSegmentId,
              origin: 'TEXT',
              aspect: o.aspect,
              polarity: o.polarity === 'POS' ? 1 : o.polarity === 'NEG' ? -1 : 0,
              isMixed: o.polarity === 'MIXED',
              intensity: o.intensity,
              weight: 1,
              targetType: target?.type ?? 'NONE',
              targetId: target?.id ?? null,
              dayNumber: o.dayRef ? (trip.refs[o.dayRef]?.dayNumber ?? null) : null,
              controllable: o.controllable,
              quote: o.quote,
              quoteVi: redact(o.quoteVi, { names }).text,
              language: r.language,
              confidence: o.confidence,
              extractionVersion: `OPINION_PROMPT_V1/${deps.model ?? deps.core.chatModel()}`.slice(0, 40),
            });
          }
        }
      }
      const targetTypeFor = (criterion: string) =>
        (({ HOTEL: 'HOTEL', MEAL: 'RESTAURANT', TRANSPORT: 'VEHICLE_ROUTE' }) as Record<string, string>)[
          criterion
        ] ?? 'TOUR';
      for (const rating of ratings) {
        const type = targetTypeFor(rating.criterionCode);
        const targets = Object.values(trip.refs).filter((t) => t.type === type);
        for (const o of ratingOpinions(rating.rating, rating.criterionCode, targets))
          rows.push({
            ...empty,
            ...o,
            feedbackId: rating.feedbackId,
            quotationId,
            ...lineage,
            marketSegmentId: resolved.get(rating.feedbackId)!.marketSegmentId,
          });
      }
      await runInTx(q.createdBy, async (trx) => {
        for (const [id, market] of resolved)
          await repo.updateMarket(trx, id, market.countryCode, market.marketSegmentId);
        await repo.replaceAutomatic(trx, quotationId, rows);
      });
      await createPreferencesService({ db, runInTx }).recompute(q.createdBy, quotationId);
      await runInTx(q.createdBy, (trx) =>
        serviceTagsRepository.suggestWithdrawals(
          trx,
          Object.values(trip.refs)
            .filter((t) => t.type === 'RESTAURANT')
            .map((t) => t.id),
        ),
      );
      return { extracted: rows.length };
    },
    async list(quotationId: number) {
      const { context: trip } = await context(quotationId);
      const [feedback, opinions, markets, pending] = await Promise.all([
        repo.feedback(db, quotationId),
        repo.list(db, quotationId),
        repo.markets(db),
        repo.pending(db, quotationId),
      ]);
      return {
        quotationId,
        extractionVersion: opinions.find((o) => o.extractionVersion)?.extractionVersion ?? null,
        pending,
        responses: feedback.map((f) => ({
          feedbackId: f.id,
          countryCode: f.countryCode,
          marketSegment: markets.find((m) => m.id === f.marketSegmentId) ?? null,
          opinions: opinions
            .filter((o) => o.feedbackId === f.id)
            .map((o) => ({
              ...o,
              target: Object.values(trip.refs).find(
                (t) => t.id === o.targetId && t.type === o.targetType,
              ) ?? { type: o.targetType, id: o.targetId, name: null },
            })),
        })),
      };
    },
    async review(actorId: number, id: number, body: z.infer<typeof ReviewOpinionSchema>) {
      const opinion = await repo.find(db, id);
      if (!opinion) throw new NotFoundError('ý kiến', id);
      const { context: trip } = await context(opinion.quotationId);
      if (
        body.target &&
        !Object.values(trip.refs).some((t) => t.type === body.target!.type && t.id === body.target!.id)
      )
        throw new BusinessRuleError('Thực thể không thuộc chuyến');
      const result = await runInTx(actorId, (trx) =>
        repo.review(trx, id, {
          reviewStatus: body.reviewStatus ?? 'CONFIRMED',
          ...(body.aspect ? { aspect: body.aspect } : {}),
          ...(body.polarity !== undefined ? { polarity: body.polarity, isMixed: false } : {}),
          ...(body.target ? { targetType: body.target.type, targetId: body.target.id } : {}),
          reviewedBy: actorId,
          reviewedAt: new Date(),
        }),
      );
      await createPreferencesService({ db, runInTx }).recompute(actorId, opinion.quotationId);
      return result;
    },
    /** Một giao dịch cho cả lô: thiếu bất kỳ id nào thì không ghi gì. Tính lại sở thích mỗi báo giá một lần. */
    async reviewMany(actorId: number, body: z.infer<typeof BulkReviewOpinionSchema>) {
      const ids = [...new Set(body.ids)];
      const found = await repo.findMany(db, ids);
      const missing = ids.find((id) => !found.some((o) => o.id === id));
      if (missing !== undefined) throw new NotFoundError('ý kiến', missing);
      const updated = await runInTx(actorId, (trx) =>
        repo.reviewMany(trx, ids, {
          reviewStatus: body.reviewStatus ?? 'CONFIRMED',
          ...(body.aspect ? { aspect: body.aspect } : {}),
          reviewedBy: actorId,
          reviewedAt: new Date(),
        }),
      );
      const quotationIds = [...new Set(found.map((o) => o.quotationId))];
      const preferences = createPreferencesService({ db, runInTx });
      for (const quotationId of quotationIds) await preferences.recompute(actorId, quotationId);
      return { updated: updated.length, quotationIds };
    },
    async reextract(actorId: number, filter: { quotationIds?: number[]; since?: string; all?: boolean }) {
      const ids = await repo.reextractIds(db, filter);
      await runInTx(actorId, async (trx) => {
        for (const id of ids) await repo.queue(trx, 'FEEDBACK_OPINION', id);
      });
      return { queued: ids.length };
    },
  };
}
