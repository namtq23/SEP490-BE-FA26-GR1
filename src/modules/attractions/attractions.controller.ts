import type { IdParamSchema } from '../../docs/common.schemas.js';
import type { HandlerInput } from '../../shared/http/route.js';
import type * as S from './attractions.schemas.js';
import type { AttractionsService } from './attractions.service.js';

type Id = typeof IdParamSchema;

export function createAttractionsController(s: AttractionsService) {
  return {
    listBySupplier: ({ params }: HandlerInput<Id, undefined, undefined>) => s.listBySupplier(params.id),
    createAttraction: ({
      user,
      params,
      body,
    }: HandlerInput<Id, undefined, typeof S.CreateAttractionBodySchema>) =>
      s.createAttraction(user.id, params.id, body),
    search: ({ query }: HandlerInput<undefined, typeof S.AttractionListQuerySchema, undefined>) =>
      s.search(query),
    getAttraction: ({ params }: HandlerInput<Id, undefined, undefined>) => s.getAttraction(params.id),
    updateAttraction: ({
      user,
      params,
      body,
    }: HandlerInput<Id, undefined, typeof S.UpdateAttractionBodySchema>) =>
      s.updateAttraction(user.id, params.id, body),
    deleteAttraction: ({ user, params }: HandlerInput<Id, undefined, undefined>) =>
      s.deleteAttraction(user.id, params.id),
    listTickets: ({ params }: HandlerInput<Id, undefined, undefined>) => s.listTickets(params.id),
    createTicket: ({
      user,
      params,
      body,
    }: HandlerInput<Id, undefined, typeof S.CreateTicketTypeBodySchema>) =>
      s.createTicket(user.id, params.id, body),
    getTicket: ({ params }: HandlerInput<Id, undefined, undefined>) => s.getTicket(params.id),
    updateTicket: ({
      user,
      params,
      body,
    }: HandlerInput<Id, undefined, typeof S.UpdateTicketTypeBodySchema>) =>
      s.updateTicket(user.id, params.id, body),
    deleteTicket: ({ user, params }: HandlerInput<Id, undefined, undefined>) =>
      s.deleteTicket(user.id, params.id),
  };
}
