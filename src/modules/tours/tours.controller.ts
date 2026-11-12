import type { IdParamSchema } from '../../docs/common.schemas.js';
import type { HandlerInput } from '../../shared/http/route.js';
import type * as S from './tours.schemas.js';
import type { createToursService } from './tours.service.js';

export function createToursController(service: ReturnType<typeof createToursService>) {
  return {
    list: ({ user, query }: HandlerInput<undefined, typeof S.TourQuerySchema, undefined>) =>
      service.list(user.id, query),
    get: ({ user, params }: HandlerInput<typeof IdParamSchema, undefined, undefined>) =>
      service.get(user.id, params.id),
    create: ({ user, body }: HandlerInput<undefined, undefined, typeof S.CreateTourSchema>) =>
      service.create(user.id, body),
    update: ({
      user,
      params,
      body,
    }: HandlerInput<typeof IdParamSchema, undefined, typeof S.UpdateTourSchema>) =>
      service.update(user.id, params.id, body),
    saveDay: ({
      user,
      params,
      body,
    }: HandlerInput<typeof S.DayParamSchema, undefined, typeof S.DayInputSchema>) =>
      service.saveDay(user.id, params.id, params.dayNumber, body),
  };
}
