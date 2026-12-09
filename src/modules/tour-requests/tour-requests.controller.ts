import type { HandlerInput } from '../../shared/http/route.js';
import type { IdParamSchema } from '../../docs/common.schemas.js';
import type {
  TourRequestInputSchema,
  TourRequestQuerySchema,
  TourRequestUpdateSchema,
} from './tour-requests.schemas.js';
import type { TourRequestsService } from './tour-requests.service.js';

export function createTourRequestsController(service: TourRequestsService) {
  return {
    list: ({ user, query }: HandlerInput<undefined, typeof TourRequestQuerySchema, undefined>) =>
      service.list(query, user),
    get: ({ user, params }: HandlerInput<typeof IdParamSchema, undefined, undefined>) =>
      service.getFor(user, params.id),
    create: ({ user, body }: HandlerInput<undefined, undefined, typeof TourRequestInputSchema>) =>
      service.create(user.id, body),
    update: ({
      user,
      params,
      body,
    }: HandlerInput<typeof IdParamSchema, undefined, typeof TourRequestUpdateSchema>) =>
      service.update(user, params.id, body),
    remove: ({ user, params }: HandlerInput<typeof IdParamSchema, undefined, undefined>) =>
      service.remove(user, params.id),
  };
}
