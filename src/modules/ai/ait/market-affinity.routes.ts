import type { AppContext } from '../../../app-context.js';
import { IdParamSchema } from '../../../docs/common.schemas.js';
import { defineRoute } from '../../../shared/http/route.js';
import { Permission } from '../../../shared/permissions.js';
import { MarketAffinityBodySchema, MarketAffinityListSchema } from './market-affinity.schemas.js';
import { createMarketAffinityService } from './market-affinity.service.js';

/** BE-AIT-12: cấu hình thị trường gần nhau (quyền user.admin). */
export function aitAffinityRoutes(ctx: AppContext) {
  const s = createMarketAffinityService({ db: ctx.db, runInTx: ctx.runInTx });
  return [
    defineRoute({
      method: 'get',
      path: '/ai/market-affinities',
      summary: 'Xem cặp thị trường gần nhau',
      permissions: [Permission.UserAdmin],
      response: { status: 200, schema: MarketAffinityListSchema },
      handler: () => s.list(),
    }),
    defineRoute({
      method: 'put',
      path: '/ai/market-affinities',
      summary: 'Thêm hoặc sửa trọng số một cặp thị trường gần nhau',
      permissions: [Permission.UserAdmin],
      request: { body: MarketAffinityBodySchema },
      response: { status: 200, schema: MarketAffinityListSchema },
      handler: ({ user, body }) => s.save(user.id, body),
    }),
    defineRoute({
      method: 'delete',
      path: '/ai/market-affinities/:id',
      summary: 'Xoá một cặp thị trường gần nhau',
      permissions: [Permission.UserAdmin],
      request: { params: IdParamSchema },
      response: { status: 204 },
      handler: ({ user, params }) => s.remove(user.id, params.id),
    }),
  ];
}
