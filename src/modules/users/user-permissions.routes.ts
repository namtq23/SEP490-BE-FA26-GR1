import type { AppContext } from '../../app-context.js';
import { IdParamSchema } from '../../docs/common.schemas.js';
import { z } from '../../docs/zod.js';
import { defineRoute, type HandlerInput } from '../../shared/http/route.js';
import { Permission } from '../../shared/permissions.js';
import { userPermissionsRepository } from './user-permissions.repository.js';
import {
  SetUserPermissionsBodySchema,
  UserPermissionsSchema,
  UserWithOverridesSchema,
} from './user-permissions.schemas.js';
import { createUserPermissionsService } from './user-permissions.service.js';
import { usersRepository } from './users.repository.js';

const admin = [Permission.UserAdmin];
type Id = typeof IdParamSchema;

/**
 * Quyền riêng theo user (GRANT/REVOKE ngoài quyền vai trò) — gắn vào usersModule.
 * `/users/permission-overrides` phải đứng trước `/users/:id`.
 */
export function userPermissionRoutes(ctx: AppContext) {
  const s = createUserPermissionsService({
    db: ctx.db,
    runInTx: ctx.runInTx,
    repo: userPermissionsRepository,
    users: usersRepository,
  });
  return [
    defineRoute({
      method: 'get',
      path: '/users/permission-overrides',
      summary: 'Danh sách user đang có quyền riêng (thêm/bớt so với vai trò)',
      permissions: admin,
      response: { status: 200, schema: z.array(UserWithOverridesSchema) },
      handler: () => s.listUsersWithOverrides(),
    }),
    defineRoute({
      method: 'get',
      path: '/users/:id/permissions',
      summary: 'Quyền của user: quyền vai trò, quyền riêng và quyền hiệu lực',
      permissions: admin,
      request: { params: IdParamSchema },
      response: { status: 200, schema: UserPermissionsSchema },
      handler: ({ params }: HandlerInput<Id, undefined, undefined>) => s.get(params.id),
    }),
    defineRoute({
      method: 'put',
      path: '/users/:id/permissions',
      summary: 'Đặt quyền riêng của user (thay toàn bộ)',
      description:
        'GRANT = cho thêm quyền vai trò chưa có; REVOKE = bớt quyền vai trò đang có. ' +
        'Không dùng được với user.admin và với quản trị viên khác.',
      permissions: admin,
      request: { params: IdParamSchema, body: SetUserPermissionsBodySchema },
      response: { status: 200, schema: UserPermissionsSchema },
      handler: ({ user, params, body }: HandlerInput<Id, undefined, typeof SetUserPermissionsBodySchema>) =>
        s.set(user.id, params.id, body),
    }),
  ];
}
