import { IdParamSchema } from '../../docs/common.schemas.js';
import { z } from '../../docs/zod.js';
import { defineRoute } from '../../shared/http/route.js';
import { Permission } from '../../shared/permissions.js';
import { API_PREFIX, type AppModule } from '../module.js';
import { suppliersRepository } from '../suppliers/suppliers.repository.js';
import { createAttractionsController } from './attractions.controller.js';
import { attractionsRepository } from './attractions.repository.js';
import * as S from './attractions.schemas.js';
import { createAttractionsService } from './attractions.service.js';

const canRead = [Permission.SupplierView, Permission.SupplierManage];
const canWrite = [Permission.SupplierManage];
const byId = { params: IdParamSchema };

export const attractionsModule: AppModule = {
  tag: {
    name: 'Attractions',
    description: 'Cảnh điểm: điểm tham quan và loại vé của NCC loại ATTRACTION (BE-ATT)',
  },
  basePath: API_PREFIX,
  routes: (ctx) => {
    const c = createAttractionsController(
      createAttractionsService({
        db: ctx.db,
        runInTx: ctx.runInTx,
        repo: attractionsRepository,
        suppliers: suppliersRepository,
      }),
    );
    return [
      defineRoute({
        method: 'get',
        path: '/suppliers/:id/attractions',
        summary: 'Điểm tham quan của NCC cảnh điểm (mọi trạng thái)',
        permissions: canRead,
        request: byId,
        response: { status: 200, schema: z.array(S.AttractionSchema) },
        handler: c.listBySupplier,
      }),
      defineRoute({
        method: 'post',
        path: '/suppliers/:id/attractions',
        summary: 'Thêm điểm tham quan (NCC phải thuộc loại ATTRACTION)',
        permissions: canWrite,
        request: { ...byId, body: S.CreateAttractionBodySchema },
        response: { status: 201, schema: S.AttractionSchema },
        handler: c.createAttraction,
      }),
      defineRoute({
        method: 'get',
        path: '/attractions',
        summary: 'Tra cứu điểm tham quan (mặc định ACTIVE; status=ALL xem hết)',
        permissions: canRead,
        request: { query: S.AttractionListQuerySchema },
        response: { status: 200, schema: S.AttractionPageSchema },
        handler: c.search,
      }),
      defineRoute({
        method: 'get',
        path: '/attractions/:id',
        summary: 'Chi tiết điểm tham quan kèm NCC và loại vé',
        permissions: canRead,
        request: byId,
        response: { status: 200, schema: S.AttractionDetailSchema },
        handler: c.getAttraction,
      }),
      defineRoute({
        method: 'patch',
        path: '/attractions/:id',
        summary: 'Sửa điểm tham quan (không đổi NCC)',
        permissions: canWrite,
        request: { ...byId, body: S.UpdateAttractionBodySchema },
        response: { status: 200, schema: S.AttractionSchema },
        handler: c.updateAttraction,
      }),
      defineRoute({
        method: 'delete',
        path: '/attractions/:id',
        summary: 'Xoá điểm tham quan chưa có loại vé (409 kèm số lượng)',
        permissions: canWrite,
        request: byId,
        response: { status: 204 },
        handler: c.deleteAttraction,
      }),
      defineRoute({
        method: 'get',
        path: '/attractions/:id/ticket-types',
        summary: 'Loại vé của điểm tham quan (kèm giá công bố đang hiệu lực)',
        permissions: canRead,
        request: byId,
        response: { status: 200, schema: z.array(S.TicketTypeSchema) },
        handler: c.listTickets,
      }),
      defineRoute({
        method: 'post',
        path: '/attractions/:id/ticket-types',
        summary: 'Thêm loại vé',
        permissions: canWrite,
        request: { ...byId, body: S.CreateTicketTypeBodySchema },
        response: { status: 201, schema: S.TicketTypeSchema },
        handler: c.createTicket,
      }),
      defineRoute({
        method: 'get',
        path: '/ticket-types/:id',
        summary: 'Chi tiết loại vé kèm điểm tham quan và NCC',
        permissions: canRead,
        request: byId,
        response: { status: 200, schema: S.TicketTypeDetailSchema },
        handler: c.getTicket,
      }),
      defineRoute({
        method: 'patch',
        path: '/ticket-types/:id',
        summary: 'Sửa loại vé (không đổi điểm tham quan)',
        permissions: canWrite,
        request: { ...byId, body: S.UpdateTicketTypeBodySchema },
        response: { status: 200, schema: S.TicketTypeSchema },
        handler: c.updateTicket,
      }),
      defineRoute({
        method: 'delete',
        path: '/ticket-types/:id',
        summary: 'Xoá loại vé chưa có giá / chưa dùng (409 kèm số lượng)',
        permissions: canWrite,
        request: byId,
        response: { status: 204 },
        handler: c.deleteTicket,
      }),
    ];
  },
};
