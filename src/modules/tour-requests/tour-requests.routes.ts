import { API_PREFIX, type AppModule } from '../module.js';
import { IdParamSchema } from '../../docs/common.schemas.js';
import { defineRoute } from '../../shared/http/route.js';
import { Permission } from '../../shared/permissions.js';
import { tourRequestsRepository } from './tour-requests.repository.js';
import { createTourRequestsService } from './tour-requests.service.js';
import { createTourRequestsController } from './tour-requests.controller.js';
import * as S from './tour-requests.schemas.js';

/**
 * UC-T02 — Tiếp nhận yêu cầu tour từ đối tác.
 * Chưa có mã quyền riêng: tái dùng quyền báo giá (đọc: view|manage, ghi: manage).
 */
export const tourRequestsModule: AppModule = {
  tag: { name: 'Tour requests', description: 'Yêu cầu tour từ đối tác (UC-T02)' },
  basePath: API_PREFIX,
  routes: (ctx) => {
    const c = createTourRequestsController(
      createTourRequestsService({ db: ctx.db, runInTx: ctx.runInTx, repo: tourRequestsRepository }),
    );
    const read = [Permission.QuotationView, Permission.QuotationManage];
    const write = [Permission.QuotationManage];
    return [
      defineRoute({
        method: 'get',
        path: '/tour-requests',
        summary: 'Danh sách và tìm kiếm yêu cầu tour',
        permissions: read,
        request: { query: S.TourRequestQuerySchema },
        response: { status: 200, schema: S.TourRequestPageSchema },
        handler: c.list,
      }),
      defineRoute({
        method: 'get',
        path: '/tour-requests/:id',
        summary: 'Chi tiết yêu cầu tour',
        permissions: read,
        request: { params: IdParamSchema },
        response: { status: 200, schema: S.TourRequestSchema },
        handler: c.get,
      }),
      defineRoute({
        method: 'post',
        path: '/tour-requests',
        summary: 'Ghi nhận yêu cầu tour từ đối tác',
        permissions: write,
        request: { body: S.TourRequestInputSchema },
        response: { status: 201, schema: S.TourRequestSchema },
        handler: c.create,
      }),
      defineRoute({
        method: 'patch',
        path: '/tour-requests/:id',
        summary: 'Sửa yêu cầu tour',
        permissions: write,
        request: { params: IdParamSchema, body: S.TourRequestUpdateSchema },
        response: { status: 200, schema: S.TourRequestSchema },
        handler: c.update,
      }),
      defineRoute({
        method: 'delete',
        path: '/tour-requests/:id',
        summary: 'Xoá yêu cầu tour chưa lập tour',
        permissions: write,
        request: { params: IdParamSchema },
        response: { status: 204 },
        handler: c.remove,
      }),
    ];
  },
};
