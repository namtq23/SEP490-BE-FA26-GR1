import type { AppContext } from '../../../app-context.js';
import { z } from '../../../docs/zod.js';
import { IdParamSchema } from '../../../docs/common.schemas.js';
import { defineRoute } from '../../../shared/http/route.js';
import { Permission } from '../../../shared/permissions.js';
import { createDraftsController } from './drafts.controller.js';
import {
  DraftParamsSchema,
  DraftCreateSchema,
  DraftApplySchema,
  DraftResponseSchema,
} from './drafts.schemas.js';
export function aitDraftRoutes(ctx: AppContext) {
  const c = createDraftsController(ctx);
  const path = '/tour-requests/:id/ai/drafts';
  return [
    defineRoute({
      method: 'post',
      path,
      summary: 'BE-AIT-06/07: Dựng lịch trình nháp, chưa tạo tour',
      permissions: [Permission.QuotationManage],
      request: { params: IdParamSchema, body: DraftCreateSchema },
      response: { status: 201, schema: DraftResponseSchema },
      handler: c.create,
    }),
    defineRoute({
      method: 'get',
      path,
      summary: 'Danh sách nháp lịch trình của yêu cầu',
      permissions: [Permission.QuotationView],
      request: { params: IdParamSchema },
      response: { status: 200, schema: z.array(DraftResponseSchema) },
      handler: c.list,
    }),
    defineRoute({
      method: 'get',
      path: `${path}/:draftId`,
      summary: 'Chi tiết nháp lịch trình',
      permissions: [Permission.QuotationView],
      request: { params: DraftParamsSchema },
      response: { status: 200, schema: DraftResponseSchema },
      handler: c.get,
    }),
    defineRoute({
      method: 'post',
      path: `${path}/:draftId/apply`,
      summary: 'BE-AIT-08: Kiểm tra lại và tạo tour từ nháp trong một transaction',
      permissions: [Permission.QuotationManage],
      request: { params: DraftParamsSchema, body: DraftApplySchema },
      response: {
        status: 201,
        schema: z.object({
          tourId: z.number().int(),
          tourCode: z.string(),
          appliedOpIds: z.array(z.string()),
        }),
      },
      handler: c.apply,
    }),
  ];
}
