import type { AppContext } from '../../../app-context.js';
import { IdParamSchema } from '../../../docs/common.schemas.js';
import { defineRoute } from '../../../shared/http/route.js';
import { Permission } from '../../../shared/permissions.js';
import { createAiCore } from '../ai-core.js';
import { requireAiEnabled } from '../ai-guard.js';
import { createServiceTagsService } from './service-tags.service.js';
import { AddTagSchema, ReviewTagSchema, SuggestTagsSchema, TagTargetSchema } from './service-tags.schemas.js';

export function aitTagRoutes(ctx: AppContext) {
  const s = createServiceTagsService({ db: ctx.db, runInTx: ctx.runInTx, core: createAiCore(ctx) });
  const guard = [requireAiEnabled({ AI_ENABLED: ctx.env.AI_ENABLED && ctx.env.AIT_ENABLED })];
  return [
    defineRoute({
      method: 'get',
      path: '/service-tags',
      summary: 'Xem nhãn dịch vụ',
      permissions: [Permission.SupplierView],
      request: { query: TagTargetSchema },
      response: { status: 200 },
      handler: ({ query }) => s.list(query),
    }),
    defineRoute({
      method: 'post',
      path: '/service-tags',
      summary: 'Thêm nhãn dịch vụ đã xác nhận',
      permissions: [Permission.SupplierManage],
      request: { body: AddTagSchema },
      response: { status: 201 },
      handler: ({ user, body }) => s.add(user.id, body),
    }),
    defineRoute({
      method: 'patch',
      path: '/service-tags/:id',
      summary: 'Duyệt nhãn dịch vụ',
      permissions: [Permission.SupplierManage],
      request: { params: IdParamSchema, body: ReviewTagSchema },
      response: { status: 200 },
      handler: ({ user, params, body }) => s.review(user.id, params.id, body.status),
    }),
    defineRoute({
      method: 'post',
      path: '/ai/service-tags/suggest',
      summary: 'Gợi ý nhãn từ thực đơn nhà hàng',
      permissions: [Permission.SupplierManage],
      middlewares: guard,
      request: { body: SuggestTagsSchema },
      response: { status: 202 },
      handler: ({ user, body }) => s.suggest(user.id, body.targetIds),
    }),
  ];
}
