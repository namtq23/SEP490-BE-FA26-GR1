import type { AppContext } from '../../../app-context.js';
import type { HandlerInput } from '../../../shared/http/route.js';
import type { IdParamSchema } from '../../../docs/common.schemas.js';
import { createAiCore } from '../ai-core.js';
import { createKnowledgeService } from '../knowledge.service.js';
import { createDraftsService } from './drafts.service.js';
import type { DraftParamsSchema, DraftCreateSchema, DraftApplySchema } from './drafts.schemas.js';
export function createDraftsController(ctx: AppContext) {
  const core = createAiCore(ctx);
  const service = createDraftsService(ctx, core, createKnowledgeService({ db: ctx.db, core }));
  return {
    create: ({
      user,
      params,
      body,
    }: HandlerInput<typeof IdParamSchema, undefined, typeof DraftCreateSchema>) =>
      service.create(user.id, params.id, body),
    list: ({ params }: HandlerInput<typeof IdParamSchema, undefined, undefined>) => service.list(params.id),
    get: ({ params }: HandlerInput<typeof DraftParamsSchema, undefined, undefined>) =>
      service.get(params.id, params.draftId),
    apply: ({
      user,
      params,
      body,
    }: HandlerInput<typeof DraftParamsSchema, undefined, typeof DraftApplySchema>) =>
      service.apply(user.id, params.id, params.draftId, body),
  };
}
