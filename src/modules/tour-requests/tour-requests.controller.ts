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
    list: ({ query }: HandlerInput<undefined, typeof TourRequestQuerySchema, undefined>) =>
      service.list(query),
    get: ({ params }: HandlerInput<typeof IdParamSchema, undefined, undefined>) => service.get(params.id),
    create: ({ user, body }: HandlerInput<undefined, undefined, typeof TourRequestInputSchema>) =>
      service.create(user.id, body),
    update: ({
      user,
      params,
      body,
    }: HandlerInput<typeof IdParamSchema, undefined, typeof TourRequestUpdateSchema>) =>
      service.update(user.id, params.id, body),
    remove: ({ user, params }: HandlerInput<typeof IdParamSchema, undefined, undefined>) =>
      service.remove(user.id, params.id),
  };
}
