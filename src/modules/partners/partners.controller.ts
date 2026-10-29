import type { HandlerInput } from '../../shared/http/route.js';
import type { IdParamSchema } from '../../docs/common.schemas.js';
import type { PartnerInputSchema, PartnerQuerySchema, PartnerUpdateSchema } from './partners.schemas.js';
import type { PartnersService } from './partners.service.js';

export function createPartnersController(service: PartnersService) {
  return {
    list: ({ query }: HandlerInput<undefined, typeof PartnerQuerySchema, undefined>) => service.list(query),
    get: ({ params }: HandlerInput<typeof IdParamSchema, undefined, undefined>) => service.get(params.id),
    create: ({ user, body }: HandlerInput<undefined, undefined, typeof PartnerInputSchema>) =>
      service.create(user.id, body),
    update: ({
      user,
      params,
      body,
    }: HandlerInput<typeof IdParamSchema, undefined, typeof PartnerUpdateSchema>) =>
      service.update(user.id, params.id, body),
    remove: ({ user, params }: HandlerInput<typeof IdParamSchema, undefined, undefined>) =>
      service.remove(user.id, params.id),
  };
}
