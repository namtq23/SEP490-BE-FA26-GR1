import type { IdParamSchema } from '../../docs/common.schemas.js';
import type { HandlerInput } from '../../shared/http/route.js';
import type * as S from './contracts.schemas.js';
import type { ContractsService } from './contracts.service.js';

type Id = typeof IdParamSchema;

export function createContractsController(s: ContractsService) {
  return {
    listContracts: ({ query }: HandlerInput<undefined, typeof S.ContractListQuerySchema, undefined>) =>
      s.listContracts(query),
    getContract: ({ params }: HandlerInput<Id, undefined, undefined>) => s.getContract(params.id),
    nextContractNumber: ({
      query,
    }: HandlerInput<undefined, typeof S.NextContractNumberQuerySchema, undefined>) =>
      s.nextContractNumber(query),
    contractNumberAvailability: ({
      query,
    }: HandlerInput<undefined, typeof S.ContractNumberAvailabilityQuerySchema, undefined>) =>
      s.contractNumberAvailability(query),
    createContract: ({ user, body }: HandlerInput<undefined, undefined, typeof S.CreateContractBodySchema>) =>
      s.createContract(user.id, body),
    updateContract: ({
      user,
      params,
      body,
    }: HandlerInput<Id, undefined, typeof S.UpdateContractBodySchema>) =>
      s.updateContract(user.id, params.id, body),
    deleteContract: ({ user, params }: HandlerInput<Id, undefined, undefined>) =>
      s.deleteContract(user.id, params.id),

    listAddenda: ({ params }: HandlerInput<Id, undefined, undefined>) => s.listAddenda(params.id),
    createAddendum: ({
      user,
      params,
      body,
    }: HandlerInput<Id, undefined, typeof S.CreateAddendumBodySchema>) =>
      s.createAddendum(user.id, params.id, body),
    updateAddendum: ({
      user,
      params,
      body,
    }: HandlerInput<Id, undefined, typeof S.UpdateAddendumBodySchema>) =>
      s.updateAddendum(user.id, params.id, body),
    deleteAddendum: ({ user, params }: HandlerInput<Id, undefined, undefined>) =>
      s.deleteAddendum(user.id, params.id),
  };
}
