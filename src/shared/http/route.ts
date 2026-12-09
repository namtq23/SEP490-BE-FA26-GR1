import type { OpenAPIRegistry, ResponseConfig, RouteConfig } from '@asteasolutions/zod-to-openapi';
import type { Request, RequestHandler, Response, Router } from 'express';
import type { z } from 'zod';
import { ErrorResponseSchema } from '../../docs/common.schemas.js';
import type { AuthUser } from '../auth-user.js';
import { requirePermission } from '../middlewares/require-permission.js';
import { validate } from '../middlewares/validate.js';
import type { PermissionCode } from '../permissions.js';

type Method = 'get' | 'post' | 'put' | 'patch' | 'delete';
type Out<T> = T extends z.ZodType ? z.output<T> : undefined;

export interface HandlerInput<P, Q, B> {
  params: Out<P>;
  query: Out<Q>;
  body: Out<B>;
  /** Luôn có giá trị với route cần đăng nhập (mặc định). */
  user: AuthUser;
  req: Request;
  res: Response;
}

/**
 * Một khai báo = route Express + validate zod + kiểm tra quyền + tài liệu OpenAPI.
 * Path dùng cú pháp Express (`/suppliers/:id`).
 */
export interface RouteDefinition<P = undefined, Q = undefined, B = undefined> {
  method: Method;
  path: string;
  summary: string;
  description?: string;
  /** false = endpoint công khai (không cần JWT). Mặc định true. */
  auth?: boolean;
  /** Người dùng cần có ít nhất một quyền trong danh sách. */
  permissions?: PermissionCode[];
  request?: { params?: P; query?: Q; body?: B };
  response: { status: 200 | 201 | 202 | 204; description?: string; schema?: z.ZodType };
  /** Middleware chạy trước validate (vd rate-limit). */
  middlewares?: RequestHandler[];
  handler: (input: HandlerInput<P, Q, B>) => Promise<unknown>;
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type AnyRoute = RouteDefinition<any, any, any>;

export function defineRoute<
  P extends z.ZodType | undefined = undefined,
  Q extends z.ZodType | undefined = undefined,
  B extends z.ZodType | undefined = undefined,
>(def: RouteDefinition<P, Q, B>): AnyRoute {
  return def as AnyRoute;
}

export interface MountOptions {
  basePath: string;
  tag: string;
  authenticate: RequestHandler;
}

const toOpenApiPath = (path: string) => path.replace(/:(\w+)/g, '{$1}');

const errorResponse = (description: string): ResponseConfig => ({
  description,
  content: { 'application/json': { schema: ErrorResponseSchema } },
});

function buildResponses(route: AnyRoute): RouteConfig['responses'] {
  const { status, schema, description } = route.response;
  const responses: RouteConfig['responses'] = {
    [status]: schema
      ? { description: description ?? 'OK', content: { 'application/json': { schema } } }
      : { description: description ?? 'Không có nội dung' },
  };
  if (route.request) responses[400] = errorResponse('Dữ liệu không hợp lệ (VALIDATION_ERROR)');
  if (route.auth !== false) responses[401] = errorResponse('Chưa đăng nhập / token không hợp lệ');
  if (route.permissions?.length) responses[403] = errorResponse('Không đủ quyền');
  if (route.request?.params) responses[404] = errorResponse('Không tìm thấy');
  if (route.method !== 'get') {
    responses[409] = errorResponse('Trùng dữ liệu / vi phạm khoá ngoại');
    responses[422] = errorResponse('Vi phạm quy tắc nghiệp vụ (thông điệp từ DB)');
  }
  return responses;
}

function registerDoc(registry: OpenAPIRegistry, route: AnyRoute, opts: MountOptions) {
  const permissionNote = route.permissions?.length
    ? `\n\n**Quyền:** ${route.permissions.join(' hoặc ')}`
    : '';
  const { params, query, body } = route.request ?? {};
  registry.registerPath({
    method: route.method,
    path: toOpenApiPath(`${opts.basePath}${route.path}`),
    tags: [opts.tag],
    summary: route.summary,
    description: `${route.description ?? ''}${permissionNote}`.trim() || undefined,
    security: route.auth === false ? [] : [{ bearerAuth: [] }],
    request: {
      params,
      query,
      body: body ? { required: true, content: { 'application/json': { schema: body } } } : undefined,
    },
    responses: buildResponses(route),
  });
}

export function mountRoutes(
  router: Router,
  registry: OpenAPIRegistry,
  opts: MountOptions,
  routes: AnyRoute[],
) {
  for (const route of routes) {
    const chain: RequestHandler[] = [...(route.middlewares ?? [])];
    if (route.auth !== false) chain.push(opts.authenticate);
    if (route.permissions?.length) chain.push(requirePermission(...route.permissions));
    chain.push(validate(route.request ?? {}));
    chain.push(async (req, res) => {
      const v = req.validated;
      const result = await route.handler({
        params: v?.params,
        query: v?.query,
        body: v?.body,
        user: req.user as AuthUser,
        req,
        res,
      });
      if (res.headersSent) return;
      if (route.response.status === 204) res.status(204).end();
      else res.status(route.response.status).json(result);
    });
    router[route.method](route.path, ...chain);
    registerDoc(registry, route, opts);
  }
}
