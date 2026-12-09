import type { HandlerInput } from '../../shared/http/route.js';
import type { IdParamSchema } from '../../docs/common.schemas.js';
import type { PartnerInputSchema, PartnerQuerySchema, PartnerUpdateSchema } from './partners.schemas.js';
import type { PartnersService } from './partners.service.js';

export function createPartnersController(service: PartnersService) {
  return {
    list: ({ user, query }: HandlerInput<undefined, typeof PartnerQuerySchema, undefined>) =>
      service.list(query, user),
    get: ({ user, params }: HandlerInput<typeof IdParamSchema, undefined, undefined>) =>
      service.getFor(user, params.id),
    create: ({ user, body }: HandlerInput<undefined, undefined, typeof PartnerInputSchema>) =>
      service.create(user, body),
    update: ({
      user,
      params,
      body,
    }: HandlerInput<typeof IdParamSchema, undefined, typeof PartnerUpdateSchema>) =>
      service.update(user, params.id, body),
    remove: ({ user, params }: HandlerInput<typeof IdParamSchema, undefined, undefined>) =>
      service.remove(user.id, params.id),
  };
}
