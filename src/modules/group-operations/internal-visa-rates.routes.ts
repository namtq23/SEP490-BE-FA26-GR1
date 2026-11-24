import type { AppContext } from '../../app-context.js';
import { z } from '../../docs/zod.js';
import { IdParamSchema } from '../../docs/common.schemas.js';
import { defineRoute } from '../../shared/http/route.js';
import { Permission as P } from '../../shared/permissions.js';
import { RateInput } from './group-operations.schemas.js';
import * as S from './internal-visa-rates.schemas.js';
import { createInternalVisaRatesService } from './internal-visa-rates.service.js';
export function internalVisaRatesRoutes(ctx: AppContext) {
  const s = createInternalVisaRatesService(ctx.db, ctx.runInTx);
  const read = [P.PriceView, P.PriceManage, P.PriceSheetApprove];
  const response = { status: 200 as const, schema: z.unknown() };
  return [
    defineRoute({
      method: 'get',
      path: '/internal-visa-rates',
      summary: 'Giá visa nội bộ của tôi hoặc hàng đợi quản lý',
      permissions: read,
      response,
      handler: ({ user }) => s.list(user.id),
    }),
    defineRoute({
      method: 'get',
      path: '/internal-visa-rates/:id',
      summary: 'Chi tiết và lịch sử giá visa nội bộ',
      permissions: read,
      request: { params: IdParamSchema },
      response,
      handler: ({ user, params }) => s.get(user.id, params.id),
    }),
    defineRoute({
      method: 'post',
      path: '/internal-visa-rates',
      summary: 'Tạo nháp giá visa công ty, chưa được sử dụng',
      permissions: [P.PriceManage],
      request: { body: RateInput },
      response,
      handler: ({ user, body }) => s.create(user.id, body),
    }),
    defineRoute({
      method: 'patch',
      path: '/internal-visa-rates/:id',
      summary: 'Sửa giá visa nháp/trả lại của mình',
      permissions: [P.PriceManage],
      request: { params: IdParamSchema, body: S.EditVisaRateInput },
      response,
      handler: ({ user, params, body }) => s.edit(user.id, params.id, body),
    }),
    defineRoute({
      method: 'post',
      path: '/internal-visa-rates/:id/review',
      summary: 'Gửi duyệt, quản lý duyệt hoặc trả lại giá visa',
      permissions: [P.PriceManage, P.PriceSheetApprove],
      request: { params: IdParamSchema, body: S.VisaRateActionInput },
      response,
      handler: ({ user, params, body }) =>
        s.action(user.id, params.id, body, user.permissions.has(P.PriceSheetApprove)),
    }),
  ];
}
