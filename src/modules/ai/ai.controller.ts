import type { AppContext } from '../../app-context.js';
import type { HandlerInput } from '../../shared/http/route.js';
import type { ReindexBodySchema } from './ai.schemas.js';
import { knowledgeSources } from './knowledge-sources.js';
import { queueReindex } from './reindex.service.js';

export function createAiController(ctx: AppContext) {
  return {
    reindex: ({ user, body }: HandlerInput<undefined, undefined, typeof ReindexBodySchema>) =>
      ctx.runInTx(user.id, (trx) => queueReindex(trx, knowledgeSources, body.sourceTypes)),
  };
}
