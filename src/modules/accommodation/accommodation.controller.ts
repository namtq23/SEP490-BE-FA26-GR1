import type { IdParamSchema } from '../../docs/common.schemas.js';
import type { HandlerInput } from '../../shared/http/route.js';
import type * as S from './accommodation.schemas.js';
import type { AccommodationService } from './accommodation.service.js';

type Id = typeof IdParamSchema;

export function createAccommodationController(s: AccommodationService) {
  return {
    listHotels: ({ params }: HandlerInput<Id, undefined, undefined>) => s.listHotels(params.id),
    createHotel: ({ user, params, body }: HandlerInput<Id, undefined, typeof S.CreateHotelBodySchema>) =>
      s.createHotel(user.id, params.id, body),
    getHotel: ({ params }: HandlerInput<Id, undefined, undefined>) => s.getHotel(params.id),
    updateHotel: ({ user, params, body }: HandlerInput<Id, undefined, typeof S.UpdateHotelBodySchema>) =>
      s.updateHotel(user.id, params.id, body),
    listRoomTypes: ({ params }: HandlerInput<Id, undefined, undefined>) => s.listRoomTypes(params.id),
    createRoomType: ({
      user,
      params,
      body,
    }: HandlerInput<Id, undefined, typeof S.CreateRoomTypeBodySchema>) =>
      s.createRoomType(user.id, params.id, body),
    searchHotels: ({ query }: HandlerInput<undefined, typeof S.HotelListQuerySchema, undefined>) =>
      s.searchHotels(query),
    getRoomType: ({ params }: HandlerInput<Id, undefined, undefined>) => s.getRoomType(params.id),
    deleteHotel: ({ user, params }: HandlerInput<Id, undefined, undefined>) =>
      s.deleteHotel(user.id, params.id),
    deleteRoomType: ({ user, params }: HandlerInput<Id, undefined, undefined>) =>
      s.deleteRoomType(user.id, params.id),
    updateRoomType: ({
      user,
      params,
      body,
    }: HandlerInput<Id, undefined, typeof S.UpdateRoomTypeBodySchema>) =>
      s.updateRoomType(user.id, params.id, body),
  };
}
