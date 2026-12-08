import type { IdParamSchema } from '../../docs/common.schemas.js';
import type { HandlerInput } from '../../shared/http/route.js';
import { Permission } from '../../shared/permissions.js';
import type * as S from './tours.schemas.js';
import type { createToursService } from './tours.service.js';

export function createToursController(service: ReturnType<typeof createToursService>) {
  return {
    list: ({ user, query }: HandlerInput<undefined, typeof S.TourQuerySchema, undefined>) =>
      service.list(user.id, query),
    creators: ({ user }: HandlerInput<undefined, undefined, undefined>) => service.creators(user.id),
    get: ({ user, params }: HandlerInput<typeof IdParamSchema, undefined, undefined>) =>
      service.get(user.id, params.id),
    create: ({ user, body }: HandlerInput<undefined, undefined, typeof S.CreateTourSchema>) =>
      service.create(user.id, body),
    fromRequest: ({ user, params }: HandlerInput<typeof IdParamSchema, undefined, undefined>) =>
      service.fromRequest(user.id, params.id),
    duplicate: ({
      user,
      params,
      body,
    }: HandlerInput<typeof IdParamSchema, undefined, typeof S.DuplicateTourSchema>) =>
      service.duplicate(user.id, params.id, body),
    remove: ({ user, params }: HandlerInput<typeof IdParamSchema, undefined, undefined>) =>
      service.remove(user.id, params.id),
    update: ({
      user,
      params,
      body,
    }: HandlerInput<typeof IdParamSchema, undefined, typeof S.UpdateTourSchema>) =>
      service.update(user.id, params.id, body),
    setStatus: ({
      user,
      params,
      body,
    }: HandlerInput<typeof IdParamSchema, undefined, typeof S.TourStatusSchema>) =>
      service.setStatus(user.id, params.id, body, user.permissions.has(Permission.UserAdmin)),
    reorderDays: ({
      user,
      params,
      body,
    }: HandlerInput<typeof IdParamSchema, undefined, typeof S.DayOrderSchema>) =>
      service.reorderDays(user.id, params.id, body),
    insertDay: ({
      user,
      params,
      body,
    }: HandlerInput<typeof IdParamSchema, undefined, typeof S.InsertDaySchema>) =>
      service.insertDay(user.id, params.id, body),
    removeDay: ({ user, params }: HandlerInput<typeof S.DayParamSchema, undefined, undefined>) =>
      service.removeDay(user.id, params.id, params.dayNumber),
    saveDay: ({
      user,
      params,
      body,
    }: HandlerInput<typeof S.DayParamSchema, undefined, typeof S.DayInputSchema>) =>
      service.saveDay(user.id, params.id, params.dayNumber, body),
  };
}
