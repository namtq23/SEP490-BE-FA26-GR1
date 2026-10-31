import type { IdParamSchema } from '../../docs/common.schemas.js';
import type { HandlerInput } from '../../shared/http/route.js';
import type * as S from './approvals.schemas.js';
import type { ApprovalsService } from './approvals.service.js';
import type { SheetAccess } from './sheet-access.js';

type Id = typeof IdParamSchema;

export function createApprovalsController(s: ApprovalsService, access: SheetAccess) {
  return {
    queue: async ({ user, query }: HandlerInput<undefined, typeof S.ApprovalQueueQuerySchema, undefined>) => {
      const allowed = await access.types(user.id);
      const serviceTypes =
        allowed === null
          ? query.serviceTypes
          : allowed.filter((t) => !query.serviceTypes || query.serviceTypes.includes(t));
      return serviceTypes?.length === 0 ? [] : s.queue({ ...query, serviceTypes });
    },
    approve: async ({ user, params, body }: HandlerInput<Id, undefined, typeof S.ApproveBodySchema>) => {
      await access.sheet(user.id, params.id);
      return s.approve(user.id, params.id, body);
    },
    returnSheet: async ({ user, params, body }: HandlerInput<Id, undefined, typeof S.ReturnBodySchema>) => {
      await access.sheet(user.id, params.id);
      return s.returnSheet(user.id, params.id, body);
    },
  };
}
