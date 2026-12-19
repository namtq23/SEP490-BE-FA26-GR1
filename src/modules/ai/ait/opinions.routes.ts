import type { AppContext } from '../../../app-context.js';
import { IdParamSchema } from '../../../docs/common.schemas.js';
import { defineRoute } from '../../../shared/http/route.js';
import { Permission } from '../../../shared/permissions.js';
import { createAiCore } from '../ai-core.js';
import { requireAiEnabled } from '../ai-guard.js';
import { BulkReviewOpinionSchema, ReextractSchema, ReviewOpinionSchema } from './opinions.schemas.js';
import { createOpinionsService } from './opinions.service.js';

export function aitOpinionRoutes(ctx: AppContext) {
  const service = createOpinionsService({
    db: ctx.db,
    runInTx: ctx.runInTx,
    core: createAiCore(ctx),
    model: ctx.env.AI_OPINION_MODEL ?? ctx.env.OPENAI_CHAT_MODEL,
    warn: (data, message) => ctx.logger.warn(data, message),
  });
  const guard = [requireAiEnabled({ AI_ENABLED: ctx.env.AI_ENABLED && ctx.env.AIT_ENABLED })];
  return [
    defineRoute({
      method: 'get',
      path: '/quotations/:id/feedback/opinions',
      summary: 'Ý kiến đã tách từ feedback',
      permissions: [Permission.QuotationView],
      middlewares: guard,
      request: { params: IdParamSchema },
      response: { status: 200 },
      handler: ({ params }) => service.list(params.id),
    }),
    defineRoute({
      method: 'patch',
      path: '/feedback-opinions',
      summary: 'Duyệt hàng loạt ý kiến đã tách',
      description:
        'Xác nhận, loại hoặc đổi khía cạnh cho nhiều ý trong một giao dịch (tối đa 1000). Thiếu id nào thì không ghi gì (404).',
      permissions: [Permission.QuotationManage],
      middlewares: guard,
      request: { body: BulkReviewOpinionSchema },
      response: { status: 200 },
      handler: ({ user, body }) => service.reviewMany(user.id, body),
    }),
    defineRoute({
      method: 'patch',
      path: '/feedback-opinions/:id',
      summary: 'Duyệt hoặc sửa ý kiến đã tách',
      permissions: [Permission.QuotationManage],
      middlewares: guard,
      request: { params: IdParamSchema, body: ReviewOpinionSchema },
      response: { status: 200 },
      handler: ({ user, params, body }) => service.review(user.id, params.id, body),
    }),
    defineRoute({
      method: 'post',
      path: '/ai/admin/opinions/reextract',
      summary: 'Tạo việc tách lại ý kiến',
      permissions: [Permission.UserAdmin],
      middlewares: guard,
      request: { body: ReextractSchema },
      response: { status: 202 },
      handler: ({ user, body }) => service.reextract(user.id, body),
    }),
  ];
}
