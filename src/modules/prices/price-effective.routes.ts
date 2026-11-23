import type { AppContext } from '../../app-context.js';
import { defineRoute } from '../../shared/http/route.js';
import { Permission } from '../../shared/permissions.js';
import { PriceEffectiveBodySchema, PriceEffectiveSchema } from './price-effective.schemas.js';
import { createPriceEffectiveService } from './price-effective.service.js';

export function priceEffectiveRoutes(ctx: AppContext) {
  const service = createPriceEffectiveService({ db: ctx.db });
  return [
    defineRoute({
      method: 'post',
      path: '/prices/repository/effective',
      summary: 'Giá thực (sau quy tắc giá) của các ô Kho giá theo ngày dùng, phân khúc, cỡ đoàn',
      description:
        'Chạy chính engine giá của báo giá trên một dòng giả định (ngày 1, số đêm, số khách) nên khớp giá vốn khi thêm dịch vụ vào báo giá với cùng ngữ cảnh. Không ghi DB.',
      permissions: [Permission.PriceView, Permission.PriceManage, Permission.QuotationManage],
      request: { body: PriceEffectiveBodySchema },
      response: { status: 200, schema: PriceEffectiveSchema },
      handler: ({ user, body }) => service.effective(user.id, body),
    }),
  ];
}
