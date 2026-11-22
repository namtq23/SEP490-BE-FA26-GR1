import { IdParamSchema } from '../../docs/common.schemas.js';
import { z } from '../../docs/zod.js';
import { defineRoute, type HandlerInput } from '../../shared/http/route.js';
import { Permission } from '../../shared/permissions.js';
import * as E from './pricing-events.schemas.js';
import type { PricingEventsService } from './pricing-events.service.js';

const canRead = [Permission.RuleView, Permission.RuleManage];
const canWrite = [Permission.RuleManage];
type Id = typeof IdParamSchema;

/** Danh mục sự kiện cho điều kiện `event` của quy tắc giá (BE-RUL-07). */
export function pricingEventRoutes(s: PricingEventsService) {
  return [
    defineRoute({
      method: 'get',
      path: '/pricing-events',
      summary: 'Danh sách sự kiện (Tết, Noel…) kèm khoảng ngày',
      permissions: canRead,
      request: { query: E.PricingEventListQuerySchema },
      response: { status: 200, schema: z.array(E.PricingEventSchema) },
      handler: ({ query }: HandlerInput<undefined, typeof E.PricingEventListQuerySchema, undefined>) =>
        s.list(query.includeDisabled),
    }),
    defineRoute({
      method: 'post',
      path: '/pricing-events',
      summary: 'Tạo sự kiện',
      permissions: canWrite,
      request: { body: E.CreatePricingEventBodySchema },
      response: { status: 201, schema: E.PricingEventSchema },
      handler: ({ user, body }: HandlerInput<undefined, undefined, typeof E.CreatePricingEventBodySchema>) =>
        s.create(user.id, body),
    }),
    defineRoute({
      method: 'patch',
      path: '/pricing-events/:id',
      summary: 'Sửa tên, tắt/bật, thay khoảng ngày của sự kiện (không đổi mã)',
      permissions: canWrite,
      request: { params: IdParamSchema, body: E.UpdatePricingEventBodySchema },
      response: { status: 200, schema: E.PricingEventSchema },
      handler: ({ user, params, body }: HandlerInput<Id, undefined, typeof E.UpdatePricingEventBodySchema>) =>
        s.update(user.id, params.id, body),
    }),
  ];
}
