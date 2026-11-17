import type { AppContext } from '../../app-context.js';
import { IdParamSchema } from '../../docs/common.schemas.js';
import { z } from '../../docs/zod.js';
import { defineRoute } from '../../shared/http/route.js';
import { Permission } from '../../shared/permissions.js';
import { QuotationDetailSchema } from '../quotations/quotations.schemas.js';
import {
  PricePreviewQuerySchema,
  PricePreviewSchema,
  QuoteFromTourSchema,
} from './tour-quotation.schemas.js';
import { createTourQuotationService } from './tour-quotation.service.js';

export function tourQuotationRoutes(ctx: AppContext) {
  const s = createTourQuotationService(ctx.db, ctx.runInTx);
  return [
    defineRoute({
      method: 'post',
      path: '/tours/:id/quotations',
      summary: 'Sao chép chương trình đoàn và tạo báo giá nguyên tử',
      permissions: [Permission.QuotationManage],
      request: { params: IdParamSchema, body: QuoteFromTourSchema },
      response: { status: 201, schema: QuotationDetailSchema },
      handler: ({ user, params, body }) => s.create(user.id, params.id, body),
    }),
    defineRoute({
      method: 'get',
      path: '/tours/:id/price-preview',
      summary: 'Xem trước dịch vụ nào tự có giá / chờ giá trước khi tạo báo giá (không ghi DB)',
      permissions: [Permission.QuotationView, Permission.QuotationManage],
      request: { params: IdParamSchema, query: PricePreviewQuerySchema },
      response: { status: 200, schema: PricePreviewSchema },
      handler: ({ user, params, query }) => s.preview(user.id, params.id, query),
    }),
    defineRoute({
      method: 'get',
      path: '/tours/:id/quotations',
      summary: 'Báo giá tạo từ tour mẫu của tôi',
      permissions: [Permission.QuotationView, Permission.QuotationManage],
      request: { params: IdParamSchema },
      response: {
        status: 200,
        schema: z.array(
          z.object({
            id: z.number(),
            quotationNumber: z.string(),
            versionNumber: z.number(),
            status: z.string(),
            startDate: z.string(),
            createdAt: z.string(),
          }),
        ),
      },
      handler: ({ user, params }) => s.list(user.id, params.id),
    }),
  ];
}
