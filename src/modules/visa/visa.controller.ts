import type { IdParamSchema } from '../../docs/common.schemas.js';
import type { HandlerInput } from '../../shared/http/route.js';
import type * as S from './visa.schemas.js';
import type { VisaService } from './visa.service.js';

type Id = typeof IdParamSchema;

export function createVisaController(s: VisaService) {
  return {
    listVisaTypes: () => s.listVisaTypes(),
    listBySupplier: ({ params }: HandlerInput<Id, undefined, undefined>) => s.listBySupplier(params.id),
    createService: ({
      user,
      params,
      body,
    }: HandlerInput<Id, undefined, typeof S.CreateVisaServiceBodySchema>) =>
      s.createService(user.id, params.id, body),
    search: ({ query }: HandlerInput<undefined, typeof S.VisaServiceListQuerySchema, undefined>) =>
      s.search(query),
    getService: ({ params }: HandlerInput<Id, undefined, undefined>) => s.getService(params.id),
    updateService: ({
      user,
      params,
      body,
    }: HandlerInput<Id, undefined, typeof S.UpdateVisaServiceBodySchema>) =>
      s.updateService(user.id, params.id, body),
    deleteService: ({ user, params }: HandlerInput<Id, undefined, undefined>) =>
      s.deleteService(user.id, params.id),
  };
}
