import type { IdParamSchema } from '../../docs/common.schemas.js';
import type { HandlerInput } from '../../shared/http/route.js';
import type * as S from './transport.schemas.js';
import type { TransportService } from './transport.service.js';

type Id = typeof IdParamSchema;

export function createTransportController(s: TransportService) {
  return {
    listBySupplier: ({ params }: HandlerInput<Id, undefined, undefined>) => s.listBySupplier(params.id),
    createRoute: ({
      user,
      params,
      body,
    }: HandlerInput<Id, undefined, typeof S.CreateVehicleRouteBodySchema>) =>
      s.createRoute(user.id, params.id, body),
    search: ({ query }: HandlerInput<undefined, typeof S.VehicleRouteListQuerySchema, undefined>) =>
      s.search(query),
    getRoute: ({ params }: HandlerInput<Id, undefined, undefined>) => s.getRoute(params.id),
    updateRoute: ({
      user,
      params,
      body,
    }: HandlerInput<Id, undefined, typeof S.UpdateVehicleRouteBodySchema>) =>
      s.updateRoute(user.id, params.id, body),
    deleteRoute: ({ user, params }: HandlerInput<Id, undefined, undefined>) =>
      s.deleteRoute(user.id, params.id),
    listVehicleTypes: () => s.listVehicleTypes(),
    createVehicleType: ({
      user,
      body,
    }: HandlerInput<undefined, undefined, typeof S.CreateVehicleTypeBodySchema>) =>
      s.createVehicleType(user.id, body),
    updateVehicleType: ({
      user,
      params,
      body,
    }: HandlerInput<Id, undefined, typeof S.UpdateVehicleTypeBodySchema>) =>
      s.updateVehicleType(user.id, params.id, body),
  };
}
