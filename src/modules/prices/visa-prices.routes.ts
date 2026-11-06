import type { AppContext } from '../../app-context.js';
import { defineRoute } from '../../shared/http/route.js';
import { Permission } from '../../shared/permissions.js';
import { ServicePriceSchema } from './prices.schemas.js';
import { createSheetAccess } from './sheet-access.js';
import { attractionPriceRules } from './attraction-price-rules.service.js';
import { createVisaPricesService } from './visa-prices.service.js';
import {
  BulkSaveVisaPrices,
  BulkVisaPricesResult,
  SaveVisaPrice,
  VisaPriceContextQuery,
  VisaPriceQuery,
  VisaPriceRulesSchema,
  VisaPrices,
} from './visa-prices.schemas.js';

export function visaPriceRoutes(ctx: Pick<AppContext, 'db' | 'runInTx'>) {
  const service = createVisaPricesService(ctx.db, ctx.runInTx);
  const access = createSheetAccess(ctx.db);
  return [
    defineRoute({
      method: 'get',
      path: '/prices/visa-prices/rules',
      summary: 'Quy tắc phù hợp với NCC visa và mùa/hiệu lực đang nhập',
      permissions: [Permission.RuleView, Permission.RuleManage],
      request: { query: VisaPriceContextQuery },
      response: { status: 200, schema: VisaPriceRulesSchema },
      handler: async ({ user, query }) => {
        await access.supplier(user.id, query.supplierId);
        return attractionPriceRules(ctx.db, query, 'VISA');
      },
    }),
    defineRoute({
      method: 'get',
      path: '/prices/visa-prices',
      summary: 'Giá visa trực tiếp (USD, theo người hoặc đoàn) và lịch sử',
      permissions: [Permission.PriceSheetView, Permission.PriceView, Permission.PriceManage],
      request: { query: VisaPriceQuery },
      response: { status: 200, schema: VisaPrices },
      handler: async ({ user, query }) => {
        await access.supplier(user.id, query.supplierId);
        return service.list(query.supplierId);
      },
    }),
    defineRoute({
      method: 'post',
      path: '/prices/visa-prices',
      summary: 'Lưu giá visa trực tiếp vào Kho giá, giữ bản giá cũ khi thay đổi',
      permissions: [Permission.PriceManage],
      request: { body: SaveVisaPrice },
      response: { status: 201, schema: ServicePriceSchema },
      handler: async ({ user, body }) => {
        await access.supplier(user.id, body.supplierId);
        return service.save(user.id, body);
      },
    }),
    defineRoute({
      method: 'post',
      path: '/prices/visa-prices/bulk',
      summary: 'Nhập nhiều giá visa một lần (tất cả hoặc không dòng nào)',
      permissions: [Permission.PriceManage],
      request: { body: BulkSaveVisaPrices },
      response: { status: 201, schema: BulkVisaPricesResult },
      handler: async ({ user, body }) => {
        await access.supplier(user.id, body.supplierId);
        return service.saveMany(user.id, body);
      },
    }),
  ];
}
