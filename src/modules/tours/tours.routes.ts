import { API_PREFIX, type AppModule } from '../module.js';
import { IdParamSchema } from '../../docs/common.schemas.js';
import { z } from '../../docs/zod.js';
import { defineRoute } from '../../shared/http/route.js';
import { Permission } from '../../shared/permissions.js';
import { toursRepository } from './tours.repository.js';
import { tourDaysRepository } from './tour-days.repository.js';
import { createToursService } from './tours.service.js';
import { createToursController } from './tours.controller.js';
import * as S from './tours.schemas.js';
import { tourQuotationRoutes } from './tour-quotation.routes.js';
import { groupOperationsRoutes } from '../group-operations/group-operations.routes.js';
import { quotationDraftRoutes } from './quotation-drafts.routes.js';
import { tourResourcesRepository } from './tour-resources.repository.js';
import { ResourcesQuerySchema, ResourcesSchema } from './tour-resources.schemas.js';

/**
 * Khung module (BE-CORE-18, Sprint 0): đã đăng ký sẵn trong modules/index.ts để PR tính năng
 * chỉ cần thêm route ở đây, không phải sửa index.ts.
 */
export const toursModule: AppModule = {
  tag: { name: 'Tours', description: 'Tour, ngày tour, dịch vụ trong ngày (BE-TOUR)' },
  basePath: API_PREFIX,
  routes: (ctx) => {
    const c = createToursController(
      createToursService({
        db: ctx.db,
        runInTx: ctx.runInTx,
        repo: toursRepository,
        dayRepo: tourDaysRepository,
        aitEnabled: ctx.env.AIT_ENABLED,
      }),
    );
    // Quản trị xem được tour (danh sách chỉ hiện tour dùng chung của người khác) để gỡ chia sẻ khi cần.
    const read = [Permission.QuotationView, Permission.QuotationManage, Permission.UserAdmin];
    const write = [Permission.QuotationManage];
    return [
      ...groupOperationsRoutes(ctx),
      defineRoute({
        method: 'get',
        path: '/tours/resources',
        summary: 'Tài nguyên từ danh mục Nhà cung cấp để ghép chương trình ngày',
        permissions: read,
        request: { query: ResourcesQuerySchema },
        response: { status: 200, schema: ResourcesSchema },
        handler: ({ query }) => tourResourcesRepository.list(ctx.db, query.supplierId),
      }),
      defineRoute({
        method: 'get',
        path: '/tours/creators',
        summary: 'Người đã tạo tour mẫu (cho bộ lọc Người tạo)',
        permissions: read,
        response: { status: 200, schema: z.array(S.TourCreatorSchema) },
        handler: c.creators,
      }),
      ...tourQuotationRoutes(ctx),
      ...quotationDraftRoutes(ctx),
      defineRoute({
        method: 'get',
        path: '/tours',
        summary: 'Tour mẫu dùng chung (không gồm chương trình đã gắn báo giá)',
        permissions: read,
        request: { query: S.TourQuerySchema },
        response: { status: 200, schema: S.TourPageSchema },
        handler: c.list,
      }),
      defineRoute({
        method: 'get',
        path: '/tours/:id',
        summary: 'Chi tiết tour mẫu (ai có quyền xem báo giá đều xem được)',
        permissions: read,
        request: { params: IdParamSchema },
        response: { status: 200, schema: S.TourDetailSchema },
        handler: c.get,
      }),
      defineRoute({
        method: 'post',
        path: '/tours',
        summary: 'Tạo tour mẫu cùng các ngày',
        permissions: write,
        request: { body: S.CreateTourSchema },
        response: { status: 201, schema: S.TourDetailSchema },
        handler: c.create,
      }),
      defineRoute({
        method: 'post',
        path: '/tours/from-request/:id',
        summary: 'Tạo hoặc tiếp tục bản nháp cá nhân từ yêu cầu tour',
        permissions: write,
        request: { params: IdParamSchema },
        response: { status: 200, schema: S.TourDetailSchema },
        handler: c.fromRequest,
      }),
      defineRoute({
        method: 'post',
        path: '/tours/:id/duplicate',
        summary: 'Nhân bản tour mẫu (vd Normal → Premium); bản sao thuộc người bấm',
        permissions: write,
        request: { params: IdParamSchema, body: S.DuplicateTourSchema },
        response: { status: 201, schema: S.TourDetailSchema },
        handler: c.duplicate,
      }),
      defineRoute({
        method: 'delete',
        path: '/tours/:id',
        summary: 'Xoá tour mẫu của mình (403 nếu không phải người tạo, 409 nếu đã dùng tạo báo giá)',
        permissions: write,
        request: { params: IdParamSchema },
        response: { status: 204 },
        handler: c.remove,
      }),
      defineRoute({
        method: 'patch',
        path: '/tours/:id',
        summary: 'Sửa tên và thời lượng tour mẫu (chỉ người tạo)',
        permissions: write,
        request: { params: IdParamSchema, body: S.UpdateTourSchema },
        response: { status: 200, schema: S.TourDetailSchema },
        handler: c.update,
      }),
      defineRoute({
        method: 'patch',
        path: '/tours/:id/status',
        summary:
          'Chuyển tour mẫu Nháp ↔ Hoàn tất (chỉ người tạo; Hoàn tất cần đủ tiêu đề + dịch vụ mỗi ngày). Quản trị (user.admin) được gỡ chia sẻ (ACTIVE → DRAFT) tour của người khác.',
        permissions: [...write, Permission.UserAdmin],
        request: { params: IdParamSchema, body: S.TourStatusSchema },
        response: { status: 200, schema: S.TourDetailSchema },
        handler: c.setStatus,
      }),
      defineRoute({
        method: 'put',
        path: '/tours/:id/days/order',
        summary: 'Đổi thứ tự ngày (nội dung giữ nguyên, chỉ đổi vị trí; chỉ người tạo)',
        permissions: write,
        request: { params: IdParamSchema, body: S.DayOrderSchema },
        response: { status: 200, schema: S.TourDetailSchema },
        handler: c.reorderDays,
      }),
      defineRoute({
        method: 'post',
        path: '/tours/:id/days',
        summary: 'Chèn một ngày trống vào vị trí `at`; các ngày sau lùi xuống (chỉ người tạo)',
        permissions: write,
        request: { params: IdParamSchema, body: S.InsertDaySchema },
        response: { status: 200, schema: S.TourDetailSchema },
        handler: c.insertDay,
      }),
      defineRoute({
        method: 'delete',
        path: '/tours/:id/days/:dayNumber',
        summary: 'Xoá một ngày (kèm dịch vụ của ngày đó); các ngày sau dồn lên (chỉ người tạo)',
        permissions: write,
        request: { params: S.DayParamSchema },
        response: { status: 200, schema: S.TourDetailSchema },
        handler: c.removeDay,
      }),
      defineRoute({
        method: 'put',
        path: '/tours/:id/days/:dayNumber',
        summary: 'Lưu nội dung ngày và thứ tự dịch vụ (chỉ người tạo)',
        permissions: write,
        request: { params: S.DayParamSchema, body: S.DayInputSchema },
        response: { status: 200, schema: S.TourDetailSchema },
        handler: c.saveDay,
      }),
    ];
  },
};
