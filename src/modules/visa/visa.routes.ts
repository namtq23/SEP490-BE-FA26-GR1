import { IdParamSchema } from '../../docs/common.schemas.js';
import { z } from '../../docs/zod.js';
import { defineRoute } from '../../shared/http/route.js';
import { Permission } from '../../shared/permissions.js';
import { API_PREFIX, type AppModule } from '../module.js';
import { suppliersRepository } from '../suppliers/suppliers.repository.js';
import { createVisaController } from './visa.controller.js';
import { visaRepository } from './visa.repository.js';
import * as S from './visa.schemas.js';
import { createVisaService } from './visa.service.js';
import { visaExemptionRoutes } from './visa-exemptions.routes.js';

const canRead = [Permission.SupplierView, Permission.SupplierManage];
const canWrite = [Permission.SupplierManage];
const byId = { params: IdParamSchema };

export const visaModule: AppModule = {
  tag: { name: 'Visa', description: 'Visa: dịch vụ visa của NCC loại VISA, hồ sơ visa (BE-VIS)' },
  basePath: API_PREFIX,
  routes: (ctx) => {
    const c = createVisaController(
      createVisaService({
        db: ctx.db,
        runInTx: ctx.runInTx,
        repo: visaRepository,
        suppliers: suppliersRepository,
      }),
    );
    return [
      defineRoute({
        method: 'get',
        path: '/visa-types',
        summary: 'Danh mục loại visa (chỉ đọc; CRUD ở BE-CAT-41 — chuyển sang catalog khi có)',
        permissions: canRead,
        response: { status: 200, schema: z.array(S.VisaTypeSchema) },
        handler: c.listVisaTypes,
      }),
      defineRoute({
        method: 'get',
        path: '/suppliers/:id/visa-services',
        summary: 'Dịch vụ visa của NCC visa',
        permissions: canRead,
        request: byId,
        response: { status: 200, schema: z.array(S.VisaServiceSchema) },
        handler: c.listBySupplier,
      }),
      defineRoute({
        method: 'post',
        path: '/suppliers/:id/visa-services',
        summary: 'Thêm dịch vụ visa (NCC phải thuộc loại VISA; loại visa phải tồn tại)',
        permissions: canWrite,
        request: { ...byId, body: S.CreateVisaServiceBodySchema },
        response: { status: 201, schema: S.VisaServiceSchema },
        handler: c.createService,
      }),
      defineRoute({
        method: 'get',
        path: '/visa-services',
        summary: 'Tra cứu dịch vụ visa (lọc NCC, loại visa, quốc gia, trạng thái NCC)',
        permissions: canRead,
        request: { query: S.VisaServiceListQuerySchema },
        response: { status: 200, schema: S.VisaServicePageSchema },
        handler: c.search,
      }),
      defineRoute({
        method: 'get',
        path: '/visa-services/:id',
        summary: 'Chi tiết dịch vụ visa kèm NCC, số giá đang dùng, số hồ sơ theo trạng thái',
        permissions: canRead,
        request: byId,
        response: { status: 200, schema: S.VisaServiceDetailSchema },
        handler: c.getService,
      }),
      defineRoute({
        method: 'patch',
        path: '/visa-services/:id',
        summary: 'Sửa dịch vụ visa (không đổi NCC)',
        permissions: canWrite,
        request: { ...byId, body: S.UpdateVisaServiceBodySchema },
        response: { status: 200, schema: S.VisaServiceSchema },
        handler: c.updateService,
      }),
      defineRoute({
        method: 'delete',
        path: '/visa-services/:id',
        summary: 'Xoá dịch vụ visa chưa dùng (409 kèm số giá / tour / hồ sơ)',
        permissions: canWrite,
        request: byId,
        response: { status: 204 },
        handler: c.deleteService,
      }),
      ...visaExemptionRoutes(ctx),
    ];
  },
};
