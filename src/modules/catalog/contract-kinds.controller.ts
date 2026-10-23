import type { IdParamSchema } from '../../docs/common.schemas.js';
import type { HandlerInput } from '../../shared/http/route.js';
import type { ContractKindsService } from './contract-kinds.service.js';
import type * as S from './contract-kinds.schemas.js';

type Id = typeof IdParamSchema;

export function createContractKindsController(s: ContractKindsService) {
  return {
    list: () => s.list(),
    create: ({ user, body }: HandlerInput<undefined, undefined, typeof S.CreateContractKindBodySchema>) =>
      s.create(user.id, body),
    update: ({ user, params, body }: HandlerInput<Id, undefined, typeof S.UpdateContractKindBodySchema>) =>
      s.update(user.id, params.id, body),
    setStatus: ({
      user,
      params,
      body,
    }: HandlerInput<Id, undefined, typeof S.ContractKindStatusBodySchema>) =>
      s.setStatus(user.id, params.id, body),
    remove: ({ user, params }: HandlerInput<Id, undefined, undefined>) => s.remove(user.id, params.id),
  };
}
