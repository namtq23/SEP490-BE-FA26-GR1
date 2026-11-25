import type { IdParamSchema } from '../../docs/common.schemas.js';
import type { HandlerInput } from '../../shared/http/route.js';
import type * as S from './pricing-rules.schemas.js';
import type { PricingRulesService, RuleScope } from './pricing-rules.service.js';
import type { SheetRulesService } from './sheet-rules.service.js';

type Id = typeof IdParamSchema;
type Body = typeof S.RuleBodySchema | typeof S.ExceptionBodySchema;

/** Một controller cho cả /rules và /rule-exceptions, khác nhau ở `scope`. */
export function createPricingRulesController(s: PricingRulesService, scope: RuleScope) {
  return {
    list: ({ query }: HandlerInput<undefined, typeof S.RuleListQuerySchema, undefined>) =>
      s.list(scope, query),
    get: ({ params }: HandlerInput<Id, undefined, undefined>) => s.get(scope, params.id),
    quotations: ({ user, params }: HandlerInput<Id, undefined, undefined>) =>
      s.quotations(user.id, scope, params.id),
    create: ({ user, body }: HandlerInput<undefined, undefined, Body>) => s.create(user.id, body),
    update: ({ user, params, body }: HandlerInput<Id, undefined, Body>) =>
      s.update(user.id, scope, params.id, body),
    setStatus: ({ user, params, body }: HandlerInput<Id, undefined, typeof S.RuleStatusBodySchema>) =>
      s.setStatus(user.id, scope, params.id, body),
    remove: ({ user, params }: HandlerInput<Id, undefined, undefined>) => s.remove(user.id, scope, params.id),
  };
}

export function createSheetRulesController(s: SheetRulesService) {
  return {
    forSheet: ({ params }: HandlerInput<Id, undefined, undefined>) => s.forSheet(params.id),
  };
}
