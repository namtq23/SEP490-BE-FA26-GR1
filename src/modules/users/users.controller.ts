import type { IdParamSchema } from '../../docs/common.schemas.js';
import type { HandlerInput } from '../../shared/http/route.js';
import type {
  CreateUserBodySchema,
  SetUserDepartmentsBodySchema,
  SetUserRolesBodySchema,
  UpdateUserBodySchema,
  UserListQuerySchema,
} from './users.schemas.js';
import type { UsersService } from './users.service.js';

type Id = typeof IdParamSchema;

export function createUsersController(service: UsersService) {
  return {
    list: ({ query }: HandlerInput<undefined, typeof UserListQuerySchema, undefined>) => service.list(query),
    get: ({ params }: HandlerInput<Id, undefined, undefined>) => service.get(params.id),
    create: ({ user, body }: HandlerInput<undefined, undefined, typeof CreateUserBodySchema>) =>
      service.create(user.id, body),
    update: ({ user, params, body }: HandlerInput<Id, undefined, typeof UpdateUserBodySchema>) =>
      service.update(user.id, params.id, body),
    lock: ({ user, params }: HandlerInput<Id, undefined, undefined>) => service.lock(user.id, params.id),
    unlock: ({ user, params }: HandlerInput<Id, undefined, undefined>) => service.unlock(user.id, params.id),
    deactivate: ({ user, params }: HandlerInput<Id, undefined, undefined>) =>
      service.deactivate(user.id, params.id),
    setRoles: ({ user, params, body }: HandlerInput<Id, undefined, typeof SetUserRolesBodySchema>) =>
      service.setRoles(user.id, params.id, body.roleIds),
    setDepartments: ({
      user,
      params,
      body,
    }: HandlerInput<Id, undefined, typeof SetUserDepartmentsBodySchema>) =>
      service.setDepartments(user.id, params.id, body.departmentIds),
    remove: ({ user, params }: HandlerInput<Id, undefined, undefined>) => service.remove(user.id, params.id),
  };
}
