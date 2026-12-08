import type { AppContext } from '../../app-context.js';
import type { IdParamSchema } from '../../docs/common.schemas.js';
import type { HandlerInput } from '../../shared/http/route.js';
import { createTourPriceEstimateService } from '../tours/tour-price-estimate.service.js';
import { Permission } from '../../shared/permissions.js';
import { createAiCore } from './ai-core.js';
import type { AskBodySchema } from './ask/ask.schemas.js';
import { createAskService, type Asker } from './ask/ask.service.js';
import type {
  RatingBodySchema,
  SourceOpenParamsSchema,
  SourceOpenQuerySchema,
} from './conversations/conversation.schemas.js';
import { createConversationService } from './conversations/conversation.service.js';
import { createSourceOpenService } from './conversations/source-open.service.js';
import type { AuthUser } from '../../shared/auth-user.js';
import { createDocumentMarkdownService } from './documents/document-markdown.service.js';
import type {
  ParseBodySchema,
  DocumentMarkdownBodySchema,
  ReindexBodySchema,
  SuggestionAcceptParamsSchema,
  SuggestionsBodySchema,
} from './ai.schemas.js';
import { knowledgeSources } from './knowledge-sources.js';
import { createKnowledgeService } from './knowledge.service.js';
import { createParseService } from './parse/parse.service.js';
import { queueReindex } from './reindex.service.js';
import { createSuggestionsService } from './suggestions/suggestions.service.js';
import { tourTemplateSource } from './trips/trip-sources.js';
import { createPreferencesService } from './ait/preferences.service.js';

export function createAiController(ctx: AppContext) {
  const core = createAiCore({ db: ctx.db, env: ctx.env, logger: ctx.logger });
  const parse = createParseService({ db: ctx.db, core, maxChars: ctx.env.AI_MAX_INPUT_CHARS });
  const documents = createDocumentMarkdownService({
    core,
    visionModel: ctx.env.OPENAI_VISION_MODEL,
    maxOcrPages: ctx.env.AI_PDF_OCR_MAX_PAGES,
  });
  const suggestions = createSuggestionsService({
    db: ctx.db,
    runInTx: ctx.runInTx,
    core,
    knowledge: createKnowledgeService({ db: ctx.db, core }),
    estimator: createTourPriceEstimateService({ db: ctx.db }),
    templateSource: tourTemplateSource,
    ...(ctx.env.AIT_ENABLED ? { marketPreferences: createPreferencesService(ctx) } : {}),
  });
  const askService = createAskService({
    db: ctx.db,
    runInTx: ctx.runInTx,
    core,
    knowledge: createKnowledgeService({ db: ctx.db, core }),
  });
  const conversations = createConversationService({ db: ctx.db, runInTx: ctx.runInTx });
  const sourceOpen = createSourceOpenService({ db: ctx.db });
  return {
    ask: ({ user, body }: HandlerInput<undefined, undefined, typeof AskBodySchema>) =>
      askService.ask(askerOf(user), body),
    conversation: ({ user, params }: HandlerInput<typeof IdParamSchema, undefined, undefined>) =>
      conversations.get(user.id, params.id),
    rate: ({ user, params, body }: HandlerInput<typeof IdParamSchema, undefined, typeof RatingBodySchema>) =>
      conversations.rate(user.id, params.id, body),
    openSource: ({
      user,
      params,
      query,
    }: HandlerInput<typeof SourceOpenParamsSchema, typeof SourceOpenQuerySchema, undefined>) =>
      sourceOpen.open(askerOf(user), params.sourceType, params.sourceId, query.page ?? null),
    reindex: ({ user, body }: HandlerInput<undefined, undefined, typeof ReindexBodySchema>) =>
      ctx.runInTx(user.id, (trx) => queueReindex(trx, knowledgeSources, body.sourceTypes)),
    parse: ({ user, body }: HandlerInput<undefined, undefined, typeof ParseBodySchema>) =>
      parse.parse(user.id, body),
    documentToMarkdown: ({
      user,
      body,
    }: HandlerInput<undefined, undefined, typeof DocumentMarkdownBodySchema>) =>
      documents.toMarkdown(user.id, body),
    suggest: ({
      user,
      params,
      body,
    }: HandlerInput<typeof IdParamSchema, undefined, typeof SuggestionsBodySchema>) =>
      suggestions.suggest(user.id, params.id, body),
    saved: ({ params }: HandlerInput<typeof IdParamSchema, undefined, undefined>) =>
      suggestions.saved(params.id),
    accept: ({ user, params }: HandlerInput<typeof SuggestionAcceptParamsSchema, undefined, undefined>) =>
      suggestions.accept(user.id, params.id, params.tourId),
  };
}

/** Người hỏi: phản hồi khách chỉ cho người xem được báo cáo phản hồi (quyết định BE-AQA Q2). */
function askerOf(user: AuthUser): Asker {
  return {
    id: user.id,
    canSeeFeedback:
      user.permissions.has(Permission.QuotationView) || user.permissions.has(Permission.QuotationManage),
  };
}
