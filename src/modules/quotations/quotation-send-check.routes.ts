import { IdParamSchema } from '../../docs/common.schemas.js';
import { defineRoute, type HandlerInput } from '../../shared/http/route.js';
import { Permission } from '../../shared/permissions.js';
import { SendCheckSchema } from './quotation-send-check.schemas.js';
import type { SendCheckService } from './quotation-send-check.service.js';
import { senderOf } from './quotation-send.js';

const canRead = [Permission.QuotationView, Permission.QuotationManage];

/** UC-Q03: kiểm tra trước khi gửi. */
export function quotationSendCheckRoutes(s: SendCheckService) {
  return [
    defineRoute({
      method: 'get',
      path: '/quotations/:id/send-check',
      summary:
        'Kiểm tra trước khi gửi: mọi lý do chặn gửi, cảnh báo và mục đạt (không ghi DB). Người xem không có quyền gửi thẳng và báo giá chưa duyệt → thêm mục chặn APPROVAL_REQUIRED',
      permissions: canRead,
      request: { params: IdParamSchema },
      response: { status: 200, schema: SendCheckSchema },
      handler: ({ user, params }: HandlerInput<typeof IdParamSchema, undefined, undefined>) =>
        s.check(params.id, senderOf(user)),
    }),
  ];
}
