import { IdParamSchema } from '../../docs/common.schemas.js';
import { z } from '../../docs/zod.js';
import { defineRoute, type HandlerInput } from '../../shared/http/route.js';
import { Permission } from '../../shared/permissions.js';
import * as S from './quotation-email.schemas.js';
import type { QuotationEmailService } from './quotation-email.service.js';
import { senderOf } from './quotation-send.js';

const canRead = [Permission.QuotationView, Permission.QuotationManage];
const canWrite = [Permission.QuotationManage];
type Id = typeof IdParamSchema;

/** UC-Q09: gửi báo giá qua email ngay trong hệ thống. */
export function quotationEmailRoutes(s: QuotationEmailService) {
  return [
    defineRoute({
      method: 'get',
      path: '/quotations/:id/email-preview',
      summary: 'Xem trước email báo giá và người nhận mặc định (email của đối tác); không ghi DB',
      permissions: canRead,
      request: { params: IdParamSchema, query: S.QuotationEmailPreviewQuerySchema },
      response: { status: 200, schema: S.QuotationEmailPreviewSchema },
      handler: ({ params, query }: HandlerInput<Id, typeof S.QuotationEmailPreviewQuerySchema, undefined>) =>
        s.preview(params.id, query.language),
    }),
    defineRoute({
      method: 'post',
      path: '/quotations/:id/emails',
      summary:
        'Gửi báo giá qua email. Chưa gửi → chuyển Đã gửi rồi gửi email; đã gửi → gửi lại. SMTP lỗi thì rollback (422)',
      permissions: canWrite,
      request: { params: IdParamSchema, body: S.SendQuotationEmailBodySchema },
      response: { status: 201, schema: S.QuotationEmailLogSchema },
      handler: ({ user, params, body }: HandlerInput<Id, undefined, typeof S.SendQuotationEmailBodySchema>) =>
        s.send(senderOf(user), params.id, body),
    }),
    defineRoute({
      method: 'get',
      path: '/quotations/:id/emails',
      summary: 'Lịch sử gửi email của báo giá, mới nhất trước',
      permissions: canRead,
      request: { params: IdParamSchema },
      response: { status: 200, schema: z.array(S.QuotationEmailLogSchema) },
      handler: ({ params }: HandlerInput<Id, undefined, undefined>) => s.history(params.id),
    }),
  ];
}
