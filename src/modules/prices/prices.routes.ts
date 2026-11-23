import { IdParamSchema } from '../../docs/common.schemas.js';
import { defineRoute } from '../../shared/http/route.js';
import { Permission } from '../../shared/permissions.js';
import { API_PREFIX, type AppModule } from '../module.js';
import { approvalRoutes } from './approvals.routes.js';
import { attractionPriceRoutes } from './attraction-prices.routes.js';
import { visaPriceRoutes } from './visa-prices.routes.js';
import { supplierPriceRoutes } from './supplier-prices.routes.js';
import { directSheetRoutes } from './direct-sheets.routes.js';
import { contractRoutes } from './contracts.routes.js';
import { priceEffectiveRoutes } from './price-effective.routes.js';
import { priceSheetRoutes } from './price-sheets.routes.js';
import { priceSheetVersionRoutes } from './price-sheet-versions.routes.js';
import { createPricesController } from './prices.controller.js';
import { pricesRepository } from './prices.repository.js';
import * as S from './prices.schemas.js';
import { createPricesService } from './prices.service.js';

const canRead = [Permission.PriceView, Permission.PriceManage];
const canWrite = [Permission.PriceManage];
const byId = { params: IdParamSchema };
const RULES =
  'Ràng buộc trong DB (hiệu lực trong HĐ/phụ lục/mùa, không chồng hiệu lực, dịch vụ đúng NCC) trả 422.';

export const pricesModule: AppModule = {
  tag: {
    name: 'Prices',
    description: 'Hợp đồng giá + phụ lục, giá dịch vụ (ẩn bằng is_active=false) và kho giá',
  },
  basePath: API_PREFIX,
  routes: (ctx) => {
    const c = createPricesController(
      createPricesService({ db: ctx.db, runInTx: ctx.runInTx, repo: pricesRepository }),
    );
    return [
      ...contractRoutes(ctx),
      ...directSheetRoutes(ctx),
      ...priceSheetVersionRoutes(ctx),
      ...priceSheetRoutes(ctx),
      ...approvalRoutes(ctx),
      ...attractionPriceRoutes(ctx),
      ...visaPriceRoutes(ctx),
      ...supplierPriceRoutes(ctx),
      ...priceEffectiveRoutes(ctx),
      // ---- Giá dịch vụ ----
      defineRoute({
        method: 'get',
        path: '/prices/service-prices',
        summary: 'Danh sách giá dịch vụ (kể cả giá đã ẩn)',
        permissions: canRead,
        request: { query: S.ServicePriceListQuerySchema },
        response: { status: 200, schema: S.ServicePricePageSchema },
        handler: c.listServicePrices,
      }),
      defineRoute({
        method: 'get',
        path: '/prices/service-prices/:id',
        summary: 'Chi tiết giá dịch vụ',
        permissions: canRead,
        request: byId,
        response: { status: 200, schema: S.ServicePriceSchema },
        handler: c.getServicePrice,
      }),
      defineRoute({
        method: 'post',
        path: '/prices/service-prices',
        summary: 'Tạo giá dịch vụ',
        description: `Chọn đúng một dịch vụ. netPrice do DB tính. ${RULES}`,
        permissions: canWrite,
        request: { body: S.CreateServicePriceBodySchema },
        response: { status: 201, schema: S.ServicePriceSchema },
        handler: c.createServicePrice,
      }),
      defineRoute({
        method: 'patch',
        path: '/prices/service-prices/:id',
        summary: 'Sửa giá dịch vụ',
        description: RULES,
        permissions: canWrite,
        request: { ...byId, body: S.UpdateServicePriceBodySchema },
        response: { status: 200, schema: S.ServicePriceSchema },
        handler: c.updateServicePrice,
      }),
      defineRoute({
        method: 'post',
        path: '/prices/service-prices/:id/deactivate',
        summary: 'Ẩn giá khỏi kho giá (is_active=false)',
        permissions: canWrite,
        request: byId,
        response: { status: 200, schema: S.ServicePriceSchema },
        handler: c.deactivateServicePrice,
      }),
      defineRoute({
        method: 'post',
        path: '/prices/service-prices/:id/activate',
        summary: 'Dùng lại giá (kiểm tra chồng hiệu lực)',
        permissions: canWrite,
        request: byId,
        response: { status: 200, schema: S.ServicePriceSchema },
        handler: c.activateServicePrice,
      }),
      // ---- Kho giá ----
      defineRoute({
        method: 'get',
        path: '/prices/repository',
        summary: 'Kho giá: giá đang dùng của NCC đang hoạt động',
        description:
          'Đọc từ view v_price_repository. Lọc theo loại dịch vụ, NCC, phân khúc, ngày sử dụng, hạng sao KS.',
        permissions: [...canRead, Permission.QuotationManage],
        request: { query: S.PriceRepositoryQuerySchema },
        response: { status: 200, schema: S.PriceRepositoryPageSchema },
        handler: c.searchRepository,
      }),
    ];
  },
};
