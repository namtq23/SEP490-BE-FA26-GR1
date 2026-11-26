import type { AppContext } from '../../app-context.js';
import type { IdParamSchema } from '../../docs/common.schemas.js';
import type { HandlerInput } from '../../shared/http/route.js';
import { createTourPriceEstimateService } from '../tours/tour-price-estimate.service.js';
import { createAiCore } from './ai-core.js';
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
  });
  return {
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
