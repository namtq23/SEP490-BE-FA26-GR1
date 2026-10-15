import type { IdParamSchema } from '../../docs/common.schemas.js';
import type { HandlerInput } from '../../shared/http/route.js';
import type * as S from './prices.schemas.js';
import type { PricesService } from './prices.service.js';

type Id = typeof IdParamSchema;

export function createPricesController(s: PricesService) {
  return {
    listContracts: ({ query }: HandlerInput<undefined, typeof S.ContractListQuerySchema, undefined>) =>
      s.listContracts(query),
    getContract: ({ params }: HandlerInput<Id, undefined, undefined>) => s.getContract(params.id),
    createContract: ({ user, body }: HandlerInput<undefined, undefined, typeof S.CreateContractBodySchema>) =>
      s.createContract(user.id, body),
    updateContract: ({
      user,
      params,
      body,
    }: HandlerInput<Id, undefined, typeof S.UpdateContractBodySchema>) =>
      s.updateContract(user.id, params.id, body),

    listServicePrices: ({
      query,
    }: HandlerInput<undefined, typeof S.ServicePriceListQuerySchema, undefined>) =>
      s.listServicePrices(query),
    getServicePrice: ({ params }: HandlerInput<Id, undefined, undefined>) => s.getServicePrice(params.id),
    createServicePrice: ({
      user,
      body,
    }: HandlerInput<undefined, undefined, typeof S.CreateServicePriceBodySchema>) =>
      s.createServicePrice(user.id, body),
    updateServicePrice: ({
      user,
      params,
      body,
    }: HandlerInput<Id, undefined, typeof S.UpdateServicePriceBodySchema>) =>
      s.updateServicePrice(user.id, params.id, body),
    deactivateServicePrice: ({ user, params }: HandlerInput<Id, undefined, undefined>) =>
      s.setServicePriceActive(user.id, params.id, false),
    activateServicePrice: ({ user, params }: HandlerInput<Id, undefined, undefined>) =>
      s.setServicePriceActive(user.id, params.id, true),

    searchRepository: ({ query }: HandlerInput<undefined, typeof S.PriceRepositoryQuerySchema, undefined>) =>
      s.searchRepository(query),
  };
}
