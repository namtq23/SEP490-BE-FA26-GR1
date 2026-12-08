import type { AppContext } from '../../../app-context.js';
import { IdParamSchema } from '../../../docs/common.schemas.js';
import { defineRoute } from '../../../shared/http/route.js';
import { Permission } from '../../../shared/permissions.js';
import { requireAiEnabled } from '../ai-guard.js';
import { createPreferencesService } from './preferences.service.js';
import { InsightQuerySchema, InsightResultSchema, TourMarketsSchema } from './insights.schemas.js';
export function aitInsightsRoutes(ctx: AppContext) {
  const service = createPreferencesService(ctx);
  const middlewares = [requireAiEnabled({ AI_ENABLED: ctx.env.AI_ENABLED && ctx.env.AIT_ENABLED })];
  return [
    defineRoute({
      method: 'get',
      path: '/market-insights',
      summary: 'Phản hồi đã tổng hợp theo thị trường',
      permissions: [Permission.QuotationView],
      middlewares,
      request: { query: InsightQuerySchema },
      response: { status: 200, schema: InsightResultSchema },
      handler: ({ query }) => service.insights(query),
    }),
    defineRoute({
      method: 'get',
      path: '/tours/:id/market-fit',
      summary: 'Mức phù hợp lịch trình với từng thị trường',
      permissions: [Permission.QuotationView],
      middlewares,
      request: { params: IdParamSchema },
      response: { status: 200, schema: TourMarketsSchema },
      handler: ({ params }) => service.tourMarkets(params.id),
    }),
  ];
}
