import { API_PREFIX, type AppModule } from '../module.js';
import { IdParamSchema } from '../../docs/common.schemas.js';
import { defineRoute } from '../../shared/http/route.js';
import { Permission } from '../../shared/permissions.js';
import { notificationsRepository } from '../notifications/notifications.repository.js';
import { partnerOwnerRepository } from './partner-owner.repository.js';
import { partnerOwnerRoutes } from './partner-owner.routes.js';
import { createPartnerOwnerService } from './partner-owner.service.js';
import { partnersRepository } from './partners.repository.js';
import { createPartnersService } from './partners.service.js';
import { createPartnersController } from './partners.controller.js';
import * as S from './partners.schemas.js';

/**
 * Khung module (BE-CORE-18, Sprint 0): đã đăng ký sẵn trong modules/index.ts để PR tính năng
 * chỉ cần thêm route ở đây, không phải sửa index.ts.
 */
export const partnersModule: AppModule = {
  tag: { name: 'Partners', description: 'Đại lý đối tác, hạn chế dịch vụ, yêu cầu tour (BE-PTN)' },
  basePath: API_PREFIX,
  routes: (ctx) => {
    const service = createPartnersService({
      db: ctx.db,
      runInTx: ctx.runInTx,
      repo: partnersRepository,
      owners: partnerOwnerRepository,
    });
    const c = createPartnersController(service);
    const owner = createPartnerOwnerService({
      db: ctx.db,
      runInTx: ctx.runInTx,
      repo: partnerOwnerRepository,
      notify: notificationsRepository.insertScanned,
      getPartner: service.get,
    });
    const read = [
      Permission.QuotationView,
      Permission.QuotationManage,
      Permission.PriceView,
      Permission.UserAdmin,
    ];
    const write = [Permission.QuotationManage, Permission.UserAdmin];
    return [
      ...partnerOwnerRoutes(owner),
      defineRoute({
        method: 'get',
        path: '/partners',
        summary: 'Danh sách và tìm kiếm đối tác',
        permissions: read,
        request: { query: S.PartnerQuerySchema },
        response: { status: 200, schema: S.PartnerPageSchema },
        handler: c.list,
      }),
      defineRoute({
        method: 'get',
        path: '/partners/:id',
        summary: 'Chi tiết đối tác và số liên kết sử dụng',
        permissions: read,
        request: { params: IdParamSchema },
        response: { status: 200, schema: S.PartnerSchema },
        handler: c.get,
      }),
      defineRoute({
        method: 'post',
        path: '/partners',
        summary: 'Thêm đối tác (Sale hoặc Quản trị)',
        permissions: write,
        request: { body: S.PartnerInputSchema },
        response: { status: 201, schema: S.PartnerSchema },
        handler: c.create,
      }),
      defineRoute({
        method: 'patch',
        path: '/partners/:id',
        summary: 'Sửa thông tin đối tác',
        permissions: write,
        request: { params: IdParamSchema, body: S.PartnerUpdateSchema },
        response: { status: 200, schema: S.PartnerSchema },
        handler: c.update,
      }),
      defineRoute({
        method: 'delete',
        path: '/partners/:id',
        summary: 'Quản trị xoá đối tác chưa sử dụng',
        permissions: [Permission.UserAdmin],
        request: { params: IdParamSchema },
        response: { status: 204 },
        handler: c.remove,
      }),
    ];
  },
};
