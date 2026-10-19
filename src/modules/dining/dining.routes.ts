import { IdParamSchema } from '../../docs/common.schemas.js';
import { z } from '../../docs/zod.js';
import { defineRoute } from '../../shared/http/route.js';
import { Permission } from '../../shared/permissions.js';
import { API_PREFIX, type AppModule } from '../module.js';
import { suppliersRepository } from '../suppliers/suppliers.repository.js';
import { createDiningController } from './dining.controller.js';
import { diningRepository } from './dining.repository.js';
import * as S from './dining.schemas.js';
import { createDiningService } from './dining.service.js';

const canRead = [Permission.SupplierView, Permission.SupplierManage];
const canWrite = [Permission.SupplierManage];
const byId = { params: IdParamSchema };

export const diningModule: AppModule = {
  tag: { name: 'Dining', description: 'Ăn uống: nhà hàng và gói menu của NCC loại DINING (BE-DIN)' },
  basePath: API_PREFIX,
  routes: (ctx) => {
    const c = createDiningController(
      createDiningService({
        db: ctx.db,
        runInTx: ctx.runInTx,
        repo: diningRepository,
        suppliers: suppliersRepository,
      }),
    );
    const route = defineRoute;
    return [
      route({
        method: 'get',
        path: '/suppliers/:id/restaurants',
        summary: 'Nhà hàng của NCC ăn uống (mọi trạng thái)',
        permissions: canRead,
        request: byId,
        response: { status: 200, schema: z.array(S.RestaurantSchema) },
        handler: c.listBySupplier,
      }),
      route({
        method: 'post',
        path: '/suppliers/:id/restaurants',
        summary: 'Thêm nhà hàng (NCC phải thuộc loại DINING)',
        permissions: canWrite,
        request: { ...byId, body: S.CreateRestaurantBodySchema },
        response: { status: 201, schema: S.RestaurantSchema },
        handler: c.createRestaurant,
      }),
      route({
        method: 'get',
        path: '/restaurants',
        summary: 'Tra cứu nhà hàng (mặc định ACTIVE; status=ALL xem hết)',
        permissions: canRead,
        request: { query: S.RestaurantListQuerySchema },
        response: { status: 200, schema: S.RestaurantPageSchema },
        handler: c.search,
      }),
      route({
        method: 'get',
        path: '/restaurants/:id',
        summary: 'Chi tiết nhà hàng kèm NCC và gói menu',
        permissions: canRead,
        request: byId,
        response: { status: 200, schema: S.RestaurantDetailSchema },
        handler: c.getRestaurant,
      }),
      route({
        method: 'patch',
        path: '/restaurants/:id',
        summary: 'Sửa nhà hàng (không đổi NCC)',
        permissions: canWrite,
        request: { ...byId, body: S.UpdateRestaurantBodySchema },
        response: { status: 200, schema: S.RestaurantSchema },
        handler: c.updateRestaurant,
      }),
      route({
        method: 'delete',
        path: '/restaurants/:id',
        summary: 'Xoá nhà hàng chưa có gói menu (409 kèm số lượng)',
        permissions: canWrite,
        request: byId,
        response: { status: 204 },
        handler: c.deleteRestaurant,
      }),
      route({
        method: 'get',
        path: '/restaurants/:id/menu-packages',
        summary: 'Gói menu của nhà hàng',
        permissions: canRead,
        request: byId,
        response: { status: 200, schema: z.array(S.MenuPackageSchema) },
        handler: c.listMenus,
      }),
      route({
        method: 'post',
        path: '/restaurants/:id/menu-packages',
        summary: 'Thêm gói menu',
        permissions: canWrite,
        request: { ...byId, body: S.CreateMenuPackageBodySchema },
        response: { status: 201, schema: S.MenuPackageSchema },
        handler: c.createMenu,
      }),
      route({
        method: 'get',
        path: '/menu-packages/:id',
        summary: 'Chi tiết gói menu kèm nhà hàng và NCC',
        permissions: canRead,
        request: byId,
        response: { status: 200, schema: S.MenuPackageDetailSchema },
        handler: c.getMenu,
      }),
      route({
        method: 'patch',
        path: '/menu-packages/:id',
        summary: 'Sửa gói menu (không đổi nhà hàng)',
        permissions: canWrite,
        request: { ...byId, body: S.UpdateMenuPackageBodySchema },
        response: { status: 200, schema: S.MenuPackageSchema },
        handler: c.updateMenu,
      }),
      route({
        method: 'delete',
        path: '/menu-packages/:id',
        summary: 'Xoá gói menu chưa có giá / chưa dùng (409 kèm số lượng)',
        permissions: canWrite,
        request: byId,
        response: { status: 204 },
        handler: c.deleteMenu,
      }),
    ];
  },
};
