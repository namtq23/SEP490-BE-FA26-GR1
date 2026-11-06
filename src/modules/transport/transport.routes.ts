import { IdParamSchema } from '../../docs/common.schemas.js';
import { z } from '../../docs/zod.js';
import { defineRoute } from '../../shared/http/route.js';
import { Permission } from '../../shared/permissions.js';
import { API_PREFIX, type AppModule } from '../module.js';
import { suppliersRepository } from '../suppliers/suppliers.repository.js';
import { createTransportController } from './transport.controller.js';
import { transportRepository } from './transport.repository.js';
import * as S from './transport.schemas.js';
import { createTransportService } from './transport.service.js';

const canRead = [Permission.SupplierView, Permission.SupplierManage];
const canWrite = [Permission.SupplierManage];
const byId = { params: IdParamSchema };

export const transportModule: AppModule = {
  tag: { name: 'Transport', description: 'Vận chuyển: tuyến xe của NCC loại TRANSPORT (BE-TRN)' },
  basePath: API_PREFIX,
  routes: (ctx) => {
    const c = createTransportController(
      createTransportService({
        db: ctx.db,
        runInTx: ctx.runInTx,
        repo: transportRepository,
        suppliers: suppliersRepository,
      }),
    );
    return [
      defineRoute({
        method: 'get',
        path: '/suppliers/:id/vehicle-routes',
        summary: 'Tuyến xe của NCC vận chuyển',
        permissions: canRead,
        request: byId,
        response: { status: 200, schema: z.array(S.VehicleRouteSchema) },
        handler: c.listBySupplier,
      }),
      defineRoute({
        method: 'post',
        path: '/suppliers/:id/vehicle-routes',
        summary: 'Thêm tuyến xe (NCC phải thuộc loại TRANSPORT)',
        permissions: canWrite,
        request: { ...byId, body: S.CreateVehicleRouteBodySchema },
        response: { status: 201, schema: S.VehicleRouteSchema },
        handler: c.createRoute,
      }),
      defineRoute({
        method: 'get',
        path: '/vehicle-routes',
        summary: 'Tra cứu tuyến xe toàn hệ thống (phân trang; lọc NCC, trạng thái NCC, từ khoá)',
        permissions: canRead,
        request: { query: S.VehicleRouteListQuerySchema },
        response: { status: 200, schema: S.VehicleRoutePageSchema },
        handler: c.search,
      }),
      defineRoute({
        method: 'get',
        path: '/vehicle-routes/:id',
        summary: 'Chi tiết tuyến kèm NCC, loại xe đã có giá và mức sử dụng',
        permissions: canRead,
        request: byId,
        response: { status: 200, schema: S.VehicleRouteDetailSchema },
        handler: c.getRoute,
      }),
      defineRoute({
        method: 'patch',
        path: '/vehicle-routes/:id',
        summary: 'Sửa tuyến xe (không đổi NCC)',
        permissions: canWrite,
        request: { ...byId, body: S.UpdateVehicleRouteBodySchema },
        response: { status: 200, schema: S.VehicleRouteSchema },
        handler: c.updateRoute,
      }),
      defineRoute({
        method: 'delete',
        path: '/vehicle-routes/:id',
        summary: 'Xoá tuyến chưa có giá / chưa dùng (409 kèm số chỗ đang dùng)',
        permissions: canWrite,
        request: byId,
        response: { status: 204 },
        handler: c.deleteRoute,
      }),
      defineRoute({
        method: 'get',
        path: '/vehicle-types',
        summary: 'Danh sách loại xe (sắp theo số chỗ)',
        permissions: canRead,
        response: { status: 200, schema: z.array(S.VehicleTypeSchema) },
        handler: c.listVehicleTypes,
      }),
      defineRoute({
        method: 'post',
        path: '/vehicle-types',
        summary: 'Thêm loại xe',
        permissions: canWrite,
        request: { body: S.CreateVehicleTypeBodySchema },
        response: { status: 201, schema: S.VehicleTypeSchema },
        handler: c.createVehicleType,
      }),
      defineRoute({
        method: 'patch',
        path: '/vehicle-types/:id',
        summary: 'Sửa loại xe',
        permissions: canWrite,
        request: { ...byId, body: S.UpdateVehicleTypeBodySchema },
        response: { status: 200, schema: S.VehicleTypeSchema },
        handler: c.updateVehicleType,
      }),
    ];
  },
};
