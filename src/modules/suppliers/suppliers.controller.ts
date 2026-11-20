import type { IdParamSchema } from '../../docs/common.schemas.js';
import type { HandlerInput } from '../../shared/http/route.js';
import type * as S from './suppliers.schemas.js';
import type { SuppliersService } from './suppliers.service.js';

type Id = typeof IdParamSchema;
type ContactParams = typeof S.ContactParamsSchema;

export function createSuppliersController(s: SuppliersService) {
  return {
    list: ({ query }: HandlerInput<undefined, typeof S.SupplierListQuerySchema, undefined>) => s.list(query),
    get: ({ params }: HandlerInput<Id, undefined, undefined>) => s.get(params.id),
    codeAvailability: ({ query }: HandlerInput<undefined, typeof S.CodeAvailabilityQuerySchema, undefined>) =>
      s.codeAvailability(query.code, query.excludeId),
    create: ({ user, body }: HandlerInput<undefined, undefined, typeof S.CreateSupplierBodySchema>) =>
      s.create(user.id, body),
    update: ({ user, params, body }: HandlerInput<Id, undefined, typeof S.UpdateSupplierBodySchema>) =>
      s.update(user.id, params.id, body),
    deactivate: ({ user, params }: HandlerInput<Id, undefined, undefined>) =>
      s.deactivate(user.id, params.id),
    activate: ({ user, params }: HandlerInput<Id, undefined, undefined>) => s.activate(user.id, params.id),
    remove: ({ user, params }: HandlerInput<Id, undefined, undefined>) => s.remove(user.id, params.id),

    listContacts: ({ params }: HandlerInput<Id, undefined, undefined>) => s.listContacts(params.id),
    addContact: ({ user, params, body }: HandlerInput<Id, undefined, typeof S.CreateContactBodySchema>) =>
      s.addContact(user.id, params.id, body),
    replaceContacts: ({
      user,
      params,
      body,
    }: HandlerInput<Id, undefined, typeof S.ReplaceContactsBodySchema>) =>
      s.replaceContacts(user.id, params.id, body),
    updateContact: ({
      user,
      params,
      body,
    }: HandlerInput<ContactParams, undefined, typeof S.UpdateContactBodySchema>) =>
      s.updateContact(user.id, params.id, params.contactId, body),
    removeContact: ({ user, params }: HandlerInput<ContactParams, undefined, undefined>) =>
      s.removeContact(user.id, params.id, params.contactId),
  };
}
