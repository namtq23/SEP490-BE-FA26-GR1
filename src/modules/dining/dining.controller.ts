import type { IdParamSchema } from '../../docs/common.schemas.js';
import type { HandlerInput } from '../../shared/http/route.js';
import type * as S from './dining.schemas.js';
import type { DiningService } from './dining.service.js';

type Id = typeof IdParamSchema;

export function createDiningController(s: DiningService) {
  return {
    listBySupplier: ({ params }: HandlerInput<Id, undefined, undefined>) => s.listBySupplier(params.id),
    createRestaurant: ({
      user,
      params,
      body,
    }: HandlerInput<Id, undefined, typeof S.CreateRestaurantBodySchema>) =>
      s.createRestaurant(user.id, params.id, body),
    search: ({ query }: HandlerInput<undefined, typeof S.RestaurantListQuerySchema, undefined>) =>
      s.search(query),
    getRestaurant: ({ params }: HandlerInput<Id, undefined, undefined>) => s.getRestaurant(params.id),
    updateRestaurant: ({
      user,
      params,
      body,
    }: HandlerInput<Id, undefined, typeof S.UpdateRestaurantBodySchema>) =>
      s.updateRestaurant(user.id, params.id, body),
    deleteRestaurant: ({ user, params }: HandlerInput<Id, undefined, undefined>) =>
      s.deleteRestaurant(user.id, params.id),
    listMenus: ({ params }: HandlerInput<Id, undefined, undefined>) => s.listMenus(params.id),
    createMenu: ({ user, params, body }: HandlerInput<Id, undefined, typeof S.CreateMenuPackageBodySchema>) =>
      s.createMenu(user.id, params.id, body),
    getMenu: ({ params }: HandlerInput<Id, undefined, undefined>) => s.getMenu(params.id),
    updateMenu: ({ user, params, body }: HandlerInput<Id, undefined, typeof S.UpdateMenuPackageBodySchema>) =>
      s.updateMenu(user.id, params.id, body),
    deleteMenu: ({ user, params }: HandlerInput<Id, undefined, undefined>) =>
      s.deleteMenu(user.id, params.id),
  };
}
