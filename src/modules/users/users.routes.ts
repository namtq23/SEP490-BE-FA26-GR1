import { IdParamSchema } from '../../docs/common.schemas.js';
import { defineRoute } from '../../shared/http/route.js';
import { Permission } from '../../shared/permissions.js';
import { createMailer } from '../../shared/mailer.js';
import { createPasswordHasher } from '../../shared/security.js';
import { API_PREFIX, type AppModule } from '../module.js';
import { userPermissionRoutes } from './user-permissions.routes.js';
import { createUsersController } from './users.controller.js';
import { usersRepository } from './users.repository.js';
import {
  CreateUserBodySchema,
  SetUserDepartmentsBodySchema,
  SetUserRolesBodySchema,
  UpdateUserBodySchema,
  UserListQuerySchema,
  UserPageSchema,
  UserSchema,
} from './users.schemas.js';
import { createUsersService } from './users.service.js';
import { auditLogsRepository } from './audit-logs.repository.js';
import { AuditLogQuerySchema, AuditPageSchema, type AuditLogQuery } from './audit-logs.schemas.js';
import { createAuditLogsService } from './audit-logs.service.js';

const admin = [Permission.UserAdmin];
const ok = { status: 200 as const, schema: UserSchema };

export const usersModule: AppModule = {
  tag: { name: 'Users', description: 'Quản trị người dùng: tạo/sửa, khoá/mở, gán vai trò & bộ phận' },
  basePath: API_PREFIX,
  routes: (ctx) => {
    const c = createUsersController(
      createUsersService({
        db: ctx.db,
        runInTx: ctx.runInTx,
        repo: usersRepository,
        passwords: createPasswordHasher(ctx.env.BCRYPT_ROUNDS),
        logger: ctx.logger,
        mailer: createMailer(ctx.env, ctx.logger),
        frontendUrl: ctx.env.FRONTEND_URL,
      }),
    );
    const byId = { params: IdParamSchema };
    const audit = createAuditLogsService({ db: ctx.db, repo: auditLogsRepository });
    return [
      ...userPermissionRoutes(ctx),
      defineRoute({
        method: 'get',
        path: '/users',
        summary: 'Danh sách người dùng',
        permissions: admin,
        request: { query: UserListQuerySchema },
        response: { status: 200, schema: UserPageSchema },
        handler: c.list,
      }),
      defineRoute({
        method: 'get',
        path: '/users/:id',
        summary: 'Chi tiết người dùng',
        permissions: admin,
        request: byId,
        response: ok,
        handler: c.get,
      }),
      defineRoute({
        method: 'post',
        path: '/users',
        summary: 'Tạo người dùng',
        permissions: admin,
        request: { body: CreateUserBodySchema },
        response: { status: 201, schema: UserSchema },
        handler: c.create,
      }),
      defineRoute({
        method: 'patch',
        path: '/users/:id',
        summary: 'Sửa thông tin / đặt lại mật khẩu',
        permissions: admin,
        request: { ...byId, body: UpdateUserBodySchema },
        response: ok,
        handler: c.update,
      }),
      defineRoute({
        method: 'post',
        path: '/users/:id/lock',
        summary: 'Khoá tài khoản',
        permissions: admin,
        request: byId,
        response: ok,
        handler: c.lock,
      }),
      defineRoute({
        method: 'post',
        path: '/users/:id/unlock',
        summary: 'Mở khoá / kích hoạt lại tài khoản (LOCKED hoặc INACTIVE → ACTIVE)',
        permissions: admin,
        request: byId,
        response: ok,
        handler: c.unlock,
      }),
      defineRoute({
        method: 'post',
        path: '/users/:id/deactivate',
        summary: 'Ngưng hoạt động tài khoản (nhân viên nghỉ việc) — không đăng nhập được',
        permissions: admin,
        request: byId,
        response: ok,
        handler: c.deactivate,
      }),
      defineRoute({
        method: 'put',
        path: '/users/:id/roles',
        summary: 'Gán vai trò (thay toàn bộ)',
        permissions: admin,
        request: { ...byId, body: SetUserRolesBodySchema },
        response: ok,
        handler: c.setRoles,
      }),
      defineRoute({
        method: 'put',
        path: '/users/:id/departments',
        summary: 'Gán bộ phận (thay toàn bộ)',
        permissions: admin,
        request: { ...byId, body: SetUserDepartmentsBodySchema },
        response: ok,
        handler: c.setDepartments,
      }),
      defineRoute({
        method: 'delete',
        path: '/users/:id',
        summary: 'Xoá vĩnh viễn người dùng',
        permissions: admin,
        request: byId,
        response: { status: 204 },
        handler: c.remove,
      }),
      defineRoute({
        method: 'get',
        path: '/admin/audit-logs',
        summary: 'Nhật ký thay đổi (mới nhất trước, chia trang) — lọc theo khu vực, người, ngày',
        permissions: admin,
        request: { query: AuditLogQuerySchema },
        response: { status: 200, schema: AuditPageSchema },
        handler: ({ query }: { query: AuditLogQuery }) => audit.list(query),
      }),
    ];
  },
};
