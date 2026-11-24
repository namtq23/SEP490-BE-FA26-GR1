import { z } from 'zod';
import { IdParamSchema } from '../../docs/common.schemas.js';
import { defineRoute, type HandlerInput } from '../../shared/http/route.js';
import { Permission } from '../../shared/permissions.js';
import { API_PREFIX, type AppModule } from '../module.js';
import {
  ApplyVisaServiceBodySchema,
  GuestInputSchema,
  GuestListSchema,
  GuestParamsSchema,
  ImportGuestsBodySchema,
  SetVisaServiceBodySchema,
  VisaQueueItemSchema,
  VisaServiceOptionSchema,
  VisaServicesQuerySchema,
  VisaTypeOptionSchema,
} from './guests.schemas.js';
import { createGuestsService } from './guests.service.js';

/** Xem đoàn: Sale (báo giá) và nhân viên visa (NCC). Quyền chi tiết (chủ báo giá, nhân viên visa) kiểm ở service. */
const canRead = [Permission.QuotationView, Permission.QuotationManage, Permission.SupplierView, Permission.SupplierManage];
const canEditRoster = [Permission.QuotationManage];
const canEditVisa = [Permission.SupplierManage];

type Params = typeof GuestParamsSchema;

/**
 * UC-D02 thông tin đoàn + UC-D03 cập nhật visa theo đoàn. Đoàn gắn thẳng vào báo giá đã xác nhận;
 * hộ chiếu cơ bản; loại visa khách chọn; nhân viên visa chọn dịch vụ visa của NCC VISA có sẵn.
 */
export const guestsModule: AppModule = {
  tag: { name: 'Guests', description: 'Đoàn khách và visa theo đoàn (UC-D02, UC-D03)' },
  basePath: API_PREFIX,
  routes: (ctx) => {
    const s = createGuestsService({ db: ctx.db, runInTx: ctx.runInTx });

    return [
      defineRoute({
        method: 'get',
        path: '/quotations/:id/guests',
        summary: 'Danh sách khách của đoàn và tóm tắt (số hộ chiếu che với người không phụ trách)',
        permissions: canRead,
        request: { params: IdParamSchema },
        response: { status: 200, schema: GuestListSchema },
        handler: ({ params, user }: HandlerInput<typeof IdParamSchema, undefined, undefined>) =>
          s.list(user, params.id),
      }),
      defineRoute({
        method: 'post',
        path: '/quotations/:id/guests',
        summary: 'Thêm một hoặc nhiều khách (form, dán hoặc nhập Excel); trùng số hộ chiếu thì từ chối cả lô',
        permissions: canEditRoster,
        request: { params: IdParamSchema, body: ImportGuestsBodySchema },
        response: { status: 201, schema: z.object({ added: z.number().int() }) },
        handler: ({ params, body, user }: HandlerInput<typeof IdParamSchema, undefined, typeof ImportGuestsBodySchema>) =>
          s.add(user, params.id, body.guests),
      }),
      defineRoute({
        method: 'put',
        path: '/quotations/:id/guests/:guestId',
        summary: 'Sửa khách; đổi loại visa hoặc quốc tịch thì bỏ dịch vụ visa đã chọn',
        permissions: canEditRoster,
        request: { params: GuestParamsSchema, body: GuestInputSchema },
        response: { status: 204 },
        handler: ({ params, body, user }: HandlerInput<Params, undefined, typeof GuestInputSchema>) =>
          s.update(user, params.id, params.guestId, body),
      }),
      defineRoute({
        method: 'delete',
        path: '/quotations/:id/guests/:guestId',
        summary: 'Xoá khách khỏi đoàn',
        permissions: canEditRoster,
        request: { params: GuestParamsSchema },
        response: { status: 204 },
        handler: ({ params, user }: HandlerInput<Params, undefined, undefined>) =>
          s.remove(user, params.id, params.guestId),
      }),
      defineRoute({
        method: 'get',
        path: '/guest-visa-types',
        summary: 'Loại visa chọn được (đang có dịch vụ của NCC VISA còn hoạt động)',
        permissions: canRead,
        response: { status: 200, schema: z.array(VisaTypeOptionSchema) },
        handler: () => s.visaTypes(),
      }),
      defineRoute({
        method: 'get',
        path: '/quotations/:id/visa-services',
        summary: 'Dịch vụ visa của NCC đúng loại, kèm giá NET vào ngày đi và số ngày xử lý',
        permissions: canRead,
        request: { params: IdParamSchema, query: VisaServicesQuerySchema },
        response: { status: 200, schema: z.array(VisaServiceOptionSchema) },
        handler: ({ params, query }: HandlerInput<typeof IdParamSchema, typeof VisaServicesQuerySchema, undefined>) =>
          s.visaServices(params.id, query.visaTypeId, query.countryId),
      }),
      defineRoute({
        method: 'put',
        path: '/quotations/:id/guests/:guestId/visa-service',
        summary: 'Nhân viên visa chọn (hoặc bỏ) dịch vụ visa cho một khách',
        permissions: canEditVisa,
        request: { params: GuestParamsSchema, body: SetVisaServiceBodySchema },
        response: { status: 204 },
        handler: ({ params, body, user }: HandlerInput<Params, undefined, typeof SetVisaServiceBodySchema>) =>
          s.setGuestVisaService(user, params.id, params.guestId, body.visaServiceId),
      }),
      defineRoute({
        method: 'post',
        path: '/quotations/:id/visa-services/apply',
        summary: 'Áp một dịch vụ visa cho mọi khách cùng loại visa trong đoàn',
        permissions: canEditVisa,
        request: { params: IdParamSchema, body: ApplyVisaServiceBodySchema },
        response: { status: 200, schema: z.object({ updated: z.number().int() }) },
        handler: ({
          params,
          body,
          user,
        }: HandlerInput<typeof IdParamSchema, undefined, typeof ApplyVisaServiceBodySchema>) =>
          s.applyVisaService(user, params.id, body.visaTypeId, body.visaServiceId),
      }),
      defineRoute({
        method: 'get',
        path: '/visa-work',
        summary: 'Hàng việc của nhân viên visa: đoàn đang "Chuẩn bị đoàn" còn khách chưa chọn dịch vụ visa',
        permissions: canEditVisa,
        response: { status: 200, schema: z.array(VisaQueueItemSchema) },
        handler: ({ user }: HandlerInput<undefined, undefined, undefined>) => s.visaQueue(user),
      }),
    ];
  },
};
