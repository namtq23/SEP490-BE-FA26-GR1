import type { AppContext } from '../../app-context.js';
import type { HandlerInput } from '../../shared/http/route.js';
import { createAiCore } from './ai-core.js';
import type { ParseBodySchema, ReindexBodySchema } from './ai.schemas.js';
import { knowledgeSources } from './knowledge-sources.js';
import { createParseService } from './parse/parse.service.js';
import { queueReindex } from './reindex.service.js';

export function createAiController(ctx: AppContext) {
  const core = createAiCore({ db: ctx.db, env: ctx.env, logger: ctx.logger });
  const parse = createParseService({ db: ctx.db, core, maxChars: ctx.env.AI_MAX_INPUT_CHARS });
  return {
    reindex: ({ user, body }: HandlerInput<undefined, undefined, typeof ReindexBodySchema>) =>
      ctx.runInTx(user.id, (trx) => queueReindex(trx, knowledgeSources, body.sourceTypes)),
    parse: ({ user, body }: HandlerInput<undefined, undefined, typeof ParseBodySchema>) =>
      parse.parse(user.id, body),
  };
}
