import type { IdParamSchema } from '../../docs/common.schemas.js';
import type { HandlerInput } from '../../shared/http/route.js';
import type * as S from './approvals.schemas.js';
import type { ApprovalsService } from './approvals.service.js';

type Id = typeof IdParamSchema;

export function createApprovalsController(s: ApprovalsService) {
  return {
    queue: ({ query }: HandlerInput<undefined, typeof S.ApprovalQueueQuerySchema, undefined>) =>
      s.queue(query),
    approve: ({ user, params, body }: HandlerInput<Id, undefined, typeof S.ApproveBodySchema>) =>
      s.approve(user.id, params.id, body),
    returnSheet: ({ user, params, body }: HandlerInput<Id, undefined, typeof S.ReturnBodySchema>) =>
      s.returnSheet(user.id, params.id, body),
  };
}
