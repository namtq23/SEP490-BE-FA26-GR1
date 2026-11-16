import type { AppContext } from '../../app-context.js';
import { IdParamSchema } from '../../docs/common.schemas.js';
import { z } from '../../docs/zod.js';
import { defineRoute } from '../../shared/http/route.js';
import { Permission } from '../../shared/permissions.js';
import { toursRepository } from './tours.repository.js';
import { quotationDraftsRepository } from './quotation-drafts.repository.js';
import { createQuotationDraftsService } from './quotation-drafts.service.js';
import { DraftBodySchema, DraftSchema, DraftSummarySchema } from './quotation-drafts.schemas.js';

export function quotationDraftRoutes(ctx: AppContext) {
  const s = createQuotationDraftsService({
    db: ctx.db,
    runInTx: ctx.runInTx,
    tours: toursRepository,
    repo: quotationDraftsRepository,
  });
  const manage = [Permission.QuotationManage];
  return [
    defineRoute({
      method: 'get',
      path: '/quotation-drafts',
      summary: 'Nháp form báo giá của tôi (chưa bấm Tạo), mới sửa trước',
      permissions: manage,
      response: { status: 200, schema: z.array(DraftSummarySchema) },
      handler: ({ user }) => s.list(user.id),
    }),
    defineRoute({
      method: 'get',
      path: '/tours/:id/quotation-draft',
      summary: 'Nháp form báo giá của tôi cho tour này (null nếu chưa có)',
      permissions: manage,
      request: { params: IdParamSchema },
      response: { status: 200, schema: DraftSchema.nullable() },
      handler: ({ user, params }) => s.get(user.id, params.id),
    }),
    defineRoute({
      method: 'put',
      path: '/tours/:id/quotation-draft',
      summary: 'Lưu / ghi đè nháp form báo giá (tự lưu từ FE)',
      permissions: manage,
      request: { params: IdParamSchema, body: DraftBodySchema },
      response: { status: 200, schema: DraftSchema },
      handler: ({ user, params, body }) => s.save(user.id, params.id, body),
    }),
    defineRoute({
      method: 'delete',
      path: '/tours/:id/quotation-draft',
      summary: 'Xoá nháp form báo giá của tôi cho tour này',
      permissions: manage,
      request: { params: IdParamSchema },
      response: { status: 204 },
      handler: ({ user, params }) => s.remove(user.id, params.id),
    }),
  ];
}
