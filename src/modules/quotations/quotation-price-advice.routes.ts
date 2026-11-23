import { IdParamSchema } from '../../docs/common.schemas.js';
import { defineRoute, type HandlerInput } from '../../shared/http/route.js';
import { Permission } from '../../shared/permissions.js';
import * as A from './quotation-price-advice.schemas.js';
import type { QuotationPriceAdviceService } from './quotation-price-advice.service.js';

const canRead = [Permission.QuotationView, Permission.QuotationManage];
const byId = { params: IdParamSchema };
type Id = typeof IdParamSchema;

/** UC-Q08: gợi ý ngưỡng, giá mục tiêu, làm tròn. Không ghi DB. */
export function quotationPriceAdviceRoutes(s: QuotationPriceAdviceService) {
  return [
    defineRoute({
      method: 'get',
      path: '/quotations/:id/pricing/suggestions',
      summary:
        'Gợi ý ngưỡng: thêm 1–3 khách hoặc dời ngày đi ±1–3 ngày để được giảm giá / bỏ phụ thu (không ghi DB)',
      permissions: canRead,
      request: byId,
      response: { status: 200, schema: A.PriceSuggestionsSchema },
      handler: ({ params }: HandlerInput<Id, undefined, undefined>) => s.suggestions(params.id),
    }),
    defineRoute({
      method: 'post',
      path: '/quotations/:id/pricing/target',
      summary:
        'Tính ngược markup từ giá/khách hoặc % lãi mong muốn, có làm tròn lên bội 1/5/10 (không ghi DB)',
      description:
        'Trả markup đề xuất cho các dòng giá bán tự động. Áp dụng bằng PATCH /quotations/:id { markupPercent }.',
      permissions: canRead,
      request: { ...byId, body: A.PriceTargetBodySchema },
      response: { status: 200, schema: A.PriceTargetSchema },
      handler: ({ params, body }: HandlerInput<Id, undefined, typeof A.PriceTargetBodySchema>) =>
        s.target(params.id, body),
    }),
  ];
}
