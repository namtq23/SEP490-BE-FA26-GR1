import type { AppContext } from '../../app-context.js';
import { IdParamSchema } from '../../docs/common.schemas.js';
import { z } from '../../docs/zod.js';
import { defineRoute } from '../../shared/http/route.js';
import { Permission } from '../../shared/permissions.js';
import { exchangeRatesRepository } from './exchange-rates.repository.js';
import * as S from './exchange-rates.schemas.js';
import { createExchangeRatesService } from './exchange-rates.service.js';

// Seller cần xem tỷ giá đang áp khi lập báo giá → quyền xem gồm cả quyền báo giá.
const canRead = [
  Permission.CatalogView,
  Permission.CatalogManage,
  Permission.QuotationView,
  Permission.QuotationManage,
  Permission.ExchangeRateManage,
];
const canWrite = [Permission.ExchangeRateManage];
const byId = { params: IdParamSchema };

/** Cấu hình › Tỷ giá (issue FE #119), gắn vào catalogModule (/api/v1/catalog/exchange-rates). */
export function exchangeRateRoutes(ctx: Pick<AppContext, 'db' | 'runInTx'>) {
  const service = createExchangeRatesService({
    db: ctx.db,
    runInTx: ctx.runInTx,
    repo: exchangeRatesRepository,
  });
  const P = '/catalog/exchange-rates';
  return [
    defineRoute({
      method: 'get',
      path: P,
      summary: 'Các kỳ tỷ giá VND/USD (mới nhất trước)',
      permissions: canRead,
      response: { status: 200, schema: z.array(S.ExchangeRatePeriodSchema) },
      handler: () => service.list(),
    }),
    defineRoute({
      method: 'get',
      path: `${P}/current`,
      summary: 'Tỷ giá áp cho một ngày (mặc định hôm nay, giờ VN); period null = chưa cấu hình',
      permissions: canRead,
      request: { query: S.CurrentRateQuerySchema },
      response: { status: 200, schema: S.CurrentExchangeRateSchema },
      handler: ({ query }) => service.current(query.date),
    }),
    defineRoute({
      method: 'post',
      path: P,
      summary: 'Thêm kỳ tỷ giá (409 nếu trùng khoảng ngày với kỳ khác)',
      permissions: canWrite,
      request: { body: S.CreateExchangeRateBodySchema },
      response: { status: 201, schema: S.ExchangeRatePeriodSchema },
      handler: ({ user, body }) => service.create(user.id, body),
    }),
    defineRoute({
      method: 'patch',
      path: `${P}/:id`,
      summary: 'Sửa kỳ tỷ giá (báo giá đã lập giữ tỷ giá cũ)',
      permissions: canWrite,
      request: { ...byId, body: S.UpdateExchangeRateBodySchema },
      response: { status: 200, schema: S.ExchangeRatePeriodSchema },
      handler: ({ user, params, body }) => service.update(user.id, params.id, body),
    }),
    defineRoute({
      method: 'delete',
      path: `${P}/:id`,
      summary: 'Xoá kỳ tỷ giá (báo giá đã lập giữ tỷ giá cũ)',
      permissions: canWrite,
      request: byId,
      response: { status: 204 },
      handler: async ({ user, params }) => {
        await service.remove(user.id, params.id);
      },
    }),
  ];
}
