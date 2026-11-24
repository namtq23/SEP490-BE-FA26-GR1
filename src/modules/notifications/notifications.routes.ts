import { IdParamSchema } from '../../docs/common.schemas.js';
import { defineRoute, type HandlerInput } from '../../shared/http/route.js';
import { Permission } from '../../shared/permissions.js';
import { API_PREFIX, type AppModule } from '../module.js';
import { quotationItemsRepository } from '../quotations/quotation-items.repository.js';
import { createQuotationPricingService } from '../quotations/quotation-pricing.service.js';
import { quotationsRepository } from '../quotations/quotations.repository.js';
import { NotificationListQuerySchema, NotificationPageSchema } from './notifications.schemas.js';
import { createNotificationsService } from './notifications.service.js';

// Nhân viên visa (bộ phận Xe–Visa: price.*) cũng nhận nhắc việc của UC-D08.
const canRead = [
  Permission.QuotationView,
  Permission.QuotationManage,
  Permission.PriceManage,
  Permission.PriceView,
];

/**
 * Thông báo cho saler (UC-Q07): báo giá sắp hết hạn, lệch quy tắc giá, giá/hợp đồng NCC sắp hết hạn
 * trước ngày đi, phiên bản được khách xác nhận/huỷ. Quét on-demand mỗi lần gọi `GET /notifications`,
 * idempotent qua `UNIQUE (recipient_id, dedupe_key)`.
 */
export const notificationsModule: AppModule = {
  tag: { name: 'Notifications', description: 'Thông báo cho saler, quét on-demand (UC-Q07)' },
  basePath: API_PREFIX,
  routes: (ctx) => {
    const repos = { quotations: quotationsRepository, items: quotationItemsRepository };
    const pricing = createQuotationPricingService({ db: ctx.db, runInTx: ctx.runInTx, ...repos });
    const s = createNotificationsService({ db: ctx.db, runInTx: ctx.runInTx, pricing });

    return [
      defineRoute({
        method: 'get',
        path: '/notifications',
        summary: 'Danh sách thông báo của người dùng hiện tại (quét on-demand trước khi trả trang)',
        permissions: canRead,
        request: { query: NotificationListQuerySchema },
        response: { status: 200, schema: NotificationPageSchema },
        handler: ({ query, user }: HandlerInput<undefined, typeof NotificationListQuerySchema, undefined>) =>
          s.list(user.id, query),
      }),
      defineRoute({
        method: 'post',
        path: '/notifications/:id/read',
        summary: 'Đánh dấu một thông báo đã đọc',
        permissions: canRead,
        request: { params: IdParamSchema },
        response: { status: 204 },
        handler: ({ params, user }: HandlerInput<typeof IdParamSchema, undefined, undefined>) =>
          s.markRead(user.id, user.id, params.id),
      }),
      defineRoute({
        method: 'post',
        path: '/notifications/read-all',
        summary: 'Đánh dấu toàn bộ thông báo của người dùng hiện tại đã đọc',
        permissions: canRead,
        response: { status: 204 },
        handler: ({ user }: HandlerInput<undefined, undefined, undefined>) => s.markAllRead(user.id, user.id),
      }),
    ];
  },
};
