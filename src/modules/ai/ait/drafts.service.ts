import type { AppContext } from '../../../app-context.js';
import type { AiCore } from '../ai-core.js';
import type { KnowledgeService } from '../knowledge.service.js';
import {
  NotFoundError,
  BusinessRuleError,
  ConflictError,
  ServiceUnavailableError,
} from '../../../shared/errors/index.js';
import { tourRequestsRepository } from '../../tour-requests/tour-requests.repository.js';
import { toursRepository } from '../../tours/tours.repository.js';
import type { DraftCreate, DraftApply } from './drafts.schemas.js';
import { draftResponse, publicPlan, version } from './drafts-response.js';
import { generatePlan } from './drafts-generate.js';

import { draftsRepository as repo, type DraftStoredPlan } from './drafts.repository.js';
import { planningContext, mappedItem } from './planning-context.js';
import { validatePlan, scorePlan } from './planning-validation.js';
import { templatePlan, baseFingerprint, operations, selectOperations } from './planning-operations.js';
import { estimatePlan } from './planning-estimate.service.js';
import { writePlanTour } from './planning-persistence.repository.js';
import { createPreferencesService } from './preferences.service.js';
import { resourceId, type ItineraryPlan } from './planning.types.js';
export { PLAN_PROMPT_V1, PLAN_PROMPT_V2 } from './drafts-generate.js';
export { draftResponse } from './drafts-response.js';

export function createDraftsService(
  ctx: AppContext,
  core: Pick<AiCore, 'callModel'>,
  /** Truy hồi ngày mẫu TOUR_DAY cho COMPOSE; thiếu → ghép không có gợi ý cấu trúc. */
  knowledge?: Pick<KnowledgeService, 'search'>,
) {
  const prefs = createPreferencesService(ctx);
  const enabled = () => {
    if (!ctx.env.AI_ENABLED || !ctx.env.AIT_ENABLED)
      throw new ServiceUnavailableError('Chức năng AI lập lịch trình chưa bật.');
  };
  const loadRequest = async (id: number) => {
    const r = await tourRequestsRepository.get(ctx.db, id);
    if (!r) throw new NotFoundError('yêu cầu tour', id);
    return r;
  };
  return {
    async create(actorId: number, requestId: number, body: DraftCreate) {
      enabled();
      const request = await loadRequest(requestId);
      const context = await planningContext(ctx.db, actorId, request, body);
      const fit = body.baseTourId ? await prefs.tourFit(body.baseTourId, request.marketSegmentId!) : null;
      const evidence = [...(fit?.risks ?? []), ...(fit?.strengths ?? [])];
      const allowedIds = new Set(evidence.flatMap((e) => e.feedbackIds));
      const basePlan = templatePlan(context);
      const { plan, violations, warnings } = await generatePlan({
        ctx,
        core,
        knowledge,
        prefs,
        actorId,
        requestId,
        request,
        body,
        context,
        basePlan,
        evidence,
        allowedIds,
      });
      if (!plan) throw new BusinessRuleError('Chưa tạo được lịch trình.');
      const estimate = violations.length
        ? {
            pricePerPerson: null,
            currency: null,
            missingPriceCount: plan.days.reduce((s, d) => s + d.items.length, 0),
            error: 'Cần xử lý lỗi lịch trình trước khi ước giá.',
          }
        : await estimatePlan(ctx.db, actorId, request, plan);
      const score = scorePlan(
        plan,
        context.candidates,
        context.rules,
        estimate.pricePerPerson,
        estimate.currency === (request.budgetCurrency ?? 'USD')
          ? Number(request.budgetPerPerson ?? 0) || null
          : null,
        estimate.missingPriceCount,
      );
      const statVersion = await repo.statVersion(ctx.db);
      const stored: DraftStoredPlan = {
        ...plan,
        meta: {
          basePlan,
          rules: context.rules,
          candidates: context.candidates,
          warnings,
          baseFingerprint: context.base ? baseFingerprint(context.baseDays) : null,
          estimateError: estimate.error,
        },
      };
      const row = await ctx.runInTx(actorId, (trx) =>
        repo.create(trx, {
          tourRequestId: requestId,
          mode: body.mode,
          baseTourId: body.baseTourId ?? null,
          marketSegmentId: request.marketSegmentId,
          plan: stored,
          ops: operations(basePlan, plan!),
          violations,
          ...score,
          estimatedPricePerPerson: estimate.pricePerPerson,
          estimateCurrency: estimate.currency,
          missingPriceCount: estimate.missingPriceCount,
          requestVersion: new Date(request.updatedAt),
          statVersion,
          createdBy: actorId,
        }),
      );
      return draftResponse(row, request);
    },
    async list(requestId: number) {
      enabled();
      const r = await loadRequest(requestId);
      return (await repo.list(ctx.db, requestId)).map((row) => draftResponse(row, r));
    },
    async get(requestId: number, id: number) {
      enabled();
      const r = await loadRequest(requestId);
      const row = await repo.get(ctx.db, requestId, id);
      if (!row) throw new NotFoundError('nháp lịch trình', id);
      return draftResponse(row, r);
    },
    async apply(actorId: number, requestId: number, id: number, body: DraftApply) {
      enabled();
      return ctx.runInTx(actorId, async (trx) => {
        await tourRequestsRepository.lock(trx, requestId);
        const request = await tourRequestsRepository.get(trx, requestId);
        if (!request) throw new NotFoundError('yêu cầu tour', requestId);
        const row = await repo.get(trx, requestId, id, true);
        if (!row) throw new NotFoundError('nháp lịch trình', id);
        if (row.appliedTourId) throw new BusinessRuleError('Nháp đã được áp dụng. Tạo nháp mới để làm lại.');
        if (version(row.requestVersion) !== version(request.updatedAt) && !body.confirmStale)
          throw new BusinessRuleError('Yêu cầu đã sửa; cần xác nhận nháp cũ hoặc tạo lại.');
        if (
          body.opIds &&
          (new Set(body.opIds).size !== body.opIds.length ||
            body.opIds.some((id) => !row.ops.some((o) => o.opId === id)))
        )
          throw new BusinessRuleError('Danh sách thao tác không hợp lệ.');
        if (body.opIds && !row.plan.meta.basePlan)
          throw new BusinessRuleError('Nháp này cần áp dụng toàn bộ kế hoạch.');
        if (row.baseTourId) {
          await toursRepository.lock(trx, row.baseTourId);
          const current = await toursRepository.days(trx, row.baseTourId);
          if (baseFingerprint(current) !== row.plan.meta.baseFingerprint)
            throw new ConflictError('Lịch trình mẫu đã thay đổi từ khi tạo nháp.', {
              conflicts: [{ code: 'TEMPLATE_CHANGED', message: 'Tạo lại nháp từ lịch trình mẫu mới.' }],
            });
        }
        const context = await planningContext(
          trx,
          actorId,
          request,
          {
            mode: row.mode as DraftCreate['mode'],
            ...(row.baseTourId ? { baseTourId: row.baseTourId } : {}),
          },
          row.mode === 'COMPOSE' ? row.plan.meta.rules.expectedAreas.map((e) => e.areaId) : undefined,
        );
        const selected = body.opIds
          ? selectOperations(row.plan.meta.basePlan!, row.ops, body.opIds)
          : publicPlan(row.plan);
        // Rebind by immutable resource IDs; reference labels may have changed after new feedback.
        const plan: ItineraryPlan = {
          ...selected,
          days: selected.days.map((d) => ({
            ...d,
            items: d.items.map((i) => {
              const c = context.candidates.find(
                (c) =>
                  c.kind === i.kind &&
                  c.id === resourceId(i) &&
                  (c.kind !== 'TRANSPORT' || c.vehicleTypeId === (i.vehicleTypeId ?? null)),
              );
              return c ? mappedItem(c, i.note, i.meals, i.source) : { ...i, ref: `UNAVAILABLE_${i.ref}` };
            }),
          })),
        };
        const { violations } = validatePlan(plan, context.candidates, context.rules);
        if (violations.length)
          throw new ConflictError('Dữ liệu đã đổi kể từ khi tạo nháp.', { conflicts: violations });
        const result = await writePlanTour(
          trx,
          actorId,
          requestId,
          plan,
          row.baseTourId,
          body.name,
          row.plan.meta.basePlan,
        );
        const appliedOpIds = body.opIds ?? row.ops.map((o) => o.opId);
        await repo.apply(trx, id, result.tourId, appliedOpIds);
        return { ...result, appliedOpIds };
      });
    },
  };
}
