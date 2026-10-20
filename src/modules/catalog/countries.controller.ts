import type { IdParamSchema } from '../../docs/common.schemas.js';
import type { HandlerInput } from '../../shared/http/route.js';
import type * as S from './countries.schemas.js';
import type { CountriesService } from './countries.service.js';

type Id = typeof IdParamSchema;

export function createCountriesController(s: CountriesService) {
  return {
    addressSuggestions: ({
      query,
    }: HandlerInput<undefined, typeof S.AddressSuggestionQuerySchema, undefined>) =>
      s.addressSuggestions(query),
    list: ({ query }: HandlerInput<undefined, typeof S.CountryListQuerySchema, undefined>) => s.list(query),
    reference: ({ query }: HandlerInput<undefined, typeof S.CountryReferenceQuerySchema, undefined>) =>
      s.reference(query),
    create: ({ user, body }: HandlerInput<undefined, undefined, typeof S.CreateCountryBodySchema>) =>
      s.create(user.id, body),
    update: ({ user, params, body }: HandlerInput<Id, undefined, typeof S.UpdateCountryBodySchema>) =>
      s.update(user.id, params.id, body),
    remove: ({ user, params }: HandlerInput<Id, undefined, undefined>) => s.remove(user.id, params.id),
  };
}
