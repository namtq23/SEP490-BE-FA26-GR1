import type { AppContext } from '../../app-context.js';
import { IdParamSchema } from '../../docs/common.schemas.js';
import { z } from '../../docs/zod.js';
import { defineRoute } from '../../shared/http/route.js';
import { Permission as P } from '../../shared/permissions.js';
import * as S from './group-operations.schemas.js';
import { createOperationsService } from './group-operations.service.js';
import { internalVisaRatesRoutes } from './internal-visa-rates.routes.js';
import { groupIntakeRoutes } from './group-intake.routes.js';
export function groupOperationsRoutes(ctx: AppContext) {
  const s = createOperationsService(ctx.db, ctx.runInTx);
  const read = [P.QuotationManage, P.PriceManage, P.PriceView];
  const response = { status: 200 as const, schema: z.unknown() };
  return [
    ...groupIntakeRoutes(ctx),
    defineRoute({
      method: 'get',
      path: '/group-operations/:id/transport-options',
      summary: 'Dòng xe đã chốt đang tính trong báo giá của đoàn, không trả giá vốn',
      permissions: [P.QuotationManage],
      request: { params: IdParamSchema },
      response,
      handler: ({ user, params }) => s.transportOptions(user.id, params.id),
    }),
    ...internalVisaRatesRoutes(ctx),
    defineRoute({
      method: 'patch',
      path: '/group-operations/:id/guests/:guestId',
      summary: 'Nhân viên visa chuẩn hoá hồ sơ khách',
      permissions: [P.PriceManage, P.PriceView],
      request: { params: S.GuestParams, body: S.GuestEditInput },
      response,
      handler: ({ user, params, body }) => s.editGuest(user.id, params.id, params.guestId, body),
    }),
    defineRoute({
      method: 'delete',
      path: '/group-operations/:id/guests/:guestId',
      summary: 'Nhân viên visa xoá khách chưa xử lý',
      permissions: [P.PriceManage, P.PriceView],
      request: { params: S.GuestParams },
      response,
      handler: ({ user, params }) => s.removeGuest(user.id, params.id, params.guestId),
    }),
    defineRoute({
      method: 'post',
      path: '/customer-groups',
      summary: 'Seller tạo đoàn khách từ báo giá đã chốt của mình',
      permissions: [P.QuotationManage],
      request: { body: S.GroupFromQuoteInput },
      response,
      handler: ({ user, body }) => s.fromQuote(user.id, body),
    }),
    defineRoute({
      method: 'get',
      path: '/visa-transport/requests',
      summary: 'Xe–Visa: hàng đợi các phiếu được giao',
      permissions: [P.PriceManage, P.PriceView],
      response,
      handler: ({ user }) => s.queue(user.id),
    }),
    defineRoute({
      method: 'post',
      path: '/group-operations/:id/quotation',
      summary: 'Liên kết báo giá đã chốt cho đoàn chưa có báo giá',
      permissions: [P.QuotationManage],
      request: { params: IdParamSchema, body: S.LinkQuoteInput },
      response,
      handler: ({ user, params, body }) => s.linkQuote(user.id, params.id, body),
    }),
    defineRoute({
      method: 'get',
      path: '/group-operations/options',
      summary: 'Tour, partner và báo giá đã chốt để lập đoàn',
      permissions: [P.QuotationManage],
      response,
      handler: ({ user }) => s.options(user.id),
    }),
    defineRoute({
      method: 'get',
      path: '/group-operations',
      summary: 'Đoàn của seller hoặc phiếu được giao',
      permissions: read,
      response,
      handler: ({ user }) => s.list(user.id),
    }),
    defineRoute({
      method: 'get',
      path: '/group-operations/staff',
      summary: 'Nhân viên Xe/Visa nhận việc',
      permissions: [P.QuotationManage],
      response,
      handler: ({ user }) => s.staff(user.id),
    }),
    defineRoute({
      method: 'get',
      path: '/group-operations/visa-rates',
      summary: 'Bảng giá visa nội bộ, không NCC',
      permissions: read,
      response,
      handler: ({ user }) => s.rates(user.id),
    }),
    defineRoute({
      method: 'post',
      path: '/group-operations/visa-rates',
      summary: 'Thêm mức giá visa nội bộ mới',
      permissions: [P.PriceManage],
      request: { body: S.RateInput },
      response,
      handler: ({ user, body }) => s.rate(user.id, body),
    }),
    defineRoute({
      method: 'post',
      path: '/group-operations',
      summary: 'Tạo hồ sơ đoàn gắn tour và báo giá đã chốt',
      permissions: [P.QuotationManage],
      request: { body: S.GroupInput },
      response,
      handler: ({ user, body }) => s.create(user.id, body),
    }),
    defineRoute({
      method: 'get',
      path: '/group-operations/:id',
      summary: 'Chi tiết đoàn theo quyền seller/người được giao',
      permissions: read,
      request: { params: IdParamSchema },
      response,
      handler: ({ user, params }) => s.get(user.id, params.id),
    }),
    defineRoute({
      method: 'post',
      path: '/group-operations/:id/guests',
      summary: 'Nhân viên visa thêm khách sau khi tiếp nhận',
      permissions: [P.PriceManage, P.PriceView],
      request: { params: IdParamSchema, body: S.GuestInput },
      response,
      handler: ({ user, params, body }) => s.addGuest(user.id, params.id, body),
    }),
    defineRoute({
      method: 'post',
      path: '/group-operations/:id/requests',
      summary: 'Tạo phiếu visa hoặc xe',
      permissions: [P.QuotationManage],
      request: { params: IdParamSchema, body: S.RequestInput },
      response,
      handler: ({ user, params, body }) => s.request(user.id, params.id, body),
    }),
    defineRoute({
      method: 'post',
      path: '/group-operation-requests/:id/actions',
      summary: 'Trao đổi, xác nhận, nhận việc và cập nhật kết quả',
      permissions: read,
      request: { params: IdParamSchema, body: S.ActionInput },
      response,
      handler: ({ user, params, body }) => s.action(user.id, params.id, body),
    }),
  ];
}
