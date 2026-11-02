import type { AppContext } from '../../app-context.js';
import { defineRoute } from '../../shared/http/route.js';
import { Permission } from '../../shared/permissions.js';
import { ServicePriceSchema } from './prices.schemas.js';
import { createSheetAccess } from './sheet-access.js';
import { createAttractionPricesService } from './attraction-prices.service.js';
import {
  AttractionPriceQuery,
  AttractionPrices,
  SaveAttractionPrice,
  AttractionPriceContextQuery,
  AttractionPriceRulesSchema,
} from './attraction-prices.schemas.js';
import { attractionPriceRules } from './attraction-price-rules.service.js';

export function attractionPriceRoutes(ctx: Pick<AppContext, 'db' | 'runInTx'>) {
  const service = createAttractionPricesService(ctx.db, ctx.runInTx);
  const access = createSheetAccess(ctx.db);
  return [
    defineRoute({
      method: 'get',
      path: '/prices/attraction-prices/rules',
      summary: 'Quy tắc phù hợp với NCC cảnh điểm và mùa/hiệu lực đang nhập',
      permissions: [Permission.RuleView, Permission.RuleManage],
      request: { query: AttractionPriceContextQuery },
      response: { status: 200, schema: AttractionPriceRulesSchema },
      handler: async ({ user, query }) => {
        await access.supplier(user.id, query.supplierId);
        return attractionPriceRules(ctx.db, query);
      },
    }),
    defineRoute({
      method: 'get',
      path: '/prices/attraction-prices',
      summary: 'Giá vé trực tiếp/công khai và lịch sử, không cần hợp đồng',
      permissions: [Permission.PriceSheetView, Permission.PriceView, Permission.PriceManage],
      request: { query: AttractionPriceQuery },
      response: { status: 200, schema: AttractionPrices },
      handler: async ({ user, query }) => {
        await access.supplier(user.id, query.supplierId);
        return service.list(query.supplierId);
      },
    }),
    defineRoute({
      method: 'post',
      path: '/prices/attraction-prices',
      summary: 'Lưu giá vé trực tiếp vào Kho giá, giữ bản giá cũ khi thay đổi',
      permissions: [Permission.PriceManage],
      request: { body: SaveAttractionPrice },
      response: { status: 201, schema: ServicePriceSchema },
      handler: async ({ user, body }) => {
        await access.supplier(user.id, body.supplierId);
        return service.save(user.id, body);
      },
    }),
  ];
}
