import { IdParamSchema } from '../../docs/common.schemas.js';
import { z } from '../../docs/zod.js';
import { defineRoute, type HandlerInput } from '../../shared/http/route.js';
import { Permission } from '../../shared/permissions.js';
import * as S from './quotation-approval.schemas.js';
import type { QuotationApprovalService } from './quotation-approval.service.js';
import { QuotationDetailSchema } from './quotations.schemas.js';

const canRead = [Permission.QuotationView, Permission.QuotationManage];
const detail = { status: 200, schema: QuotationDetailSchema } as const;
type Id = typeof IdParamSchema;
type ById<B = undefined> = HandlerInput<Id, undefined, B>;

/** Duyệt báo giá tùy chọn: Sale không có quyền gửi thẳng gửi duyệt, Trưởng BP Thị trường duyệt / trả về. */
export function quotationApprovalRoutes(s: QuotationApprovalService) {
  return [
    defineRoute({
      method: 'post',
      path: '/quotations/:id/approval/submit',
      summary: 'Gửi duyệt (người tạo; bản chưa gửi, qua hết kiểm tra trước khi gửi). Khoá sửa khi chờ duyệt',
      permissions: [Permission.QuotationManage],
      request: { params: IdParamSchema },
      response: detail,
      handler: ({ user, params }: ById) => s.submit(user.id, params.id),
    }),
    defineRoute({
      method: 'post',
      path: '/quotations/:id/approval/withdraw',
      summary: 'Rút yêu cầu duyệt (người tạo) để sửa tiếp',
      permissions: [Permission.QuotationManage],
      request: { params: IdParamSchema },
      response: detail,
      handler: ({ user, params }: ById) => s.withdraw(user.id, params.id),
    }),
    defineRoute({
      method: 'post',
      path: '/quotations/:id/approval/approve',
      summary: 'Duyệt báo giá đang chờ (Trưởng BP Thị trường; không tự duyệt báo giá của mình)',
      permissions: [Permission.QuotationApprove],
      request: { params: IdParamSchema, body: S.ApproveQuotationBodySchema },
      response: detail,
      handler: ({ user, params, body }: ById<typeof S.ApproveQuotationBodySchema>) =>
        s.approve(user.id, params.id, body.comment),
    }),
    defineRoute({
      method: 'post',
      path: '/quotations/:id/approval/reject',
      summary: 'Trả về báo giá đang chờ, bắt buộc lý do (Trưởng BP Thị trường)',
      permissions: [Permission.QuotationApprove],
      request: { params: IdParamSchema, body: S.RejectQuotationBodySchema },
      response: detail,
      handler: ({ user, params, body }: ById<typeof S.RejectQuotationBodySchema>) =>
        s.reject(user.id, params.id, body.comment),
    }),
    defineRoute({
      method: 'get',
      path: '/quotations/:id/approval',
      summary: 'Lịch sử duyệt của báo giá, mới nhất trước',
      permissions: [...canRead, Permission.QuotationApprove],
      request: { params: IdParamSchema },
      response: { status: 200, schema: z.array(S.QuotationApprovalEventSchema) },
      handler: ({ params }: ById) => s.history(params.id),
    }),
  ];
}
