import type { AppContext } from '../../app-context.js';
import { defineRoute } from '../../shared/http/route.js';
import { Permission } from '../../shared/permissions.js';
import { pricesRepository } from './prices.repository.js';
import { SupplierPriceQuerySchema, SupplierPricesSchema } from './prices.schemas.js';
import { createSheetAccess } from './sheet-access.js';

/** Giá của một NCC kèm lịch sử, cho tab Giá ở hồ sơ NCC và khung xem nhanh Kho giá. */
export function supplierPriceRoutes(ctx: Pick<AppContext, 'db'>) {
  const access = createSheetAccess(ctx.db);
  return [
    defineRoute({
      method: 'get',
      path: '/prices/supplier-prices',
      summary: 'Mọi giá của một NCC, gồm giá đã ngừng dùng (lịch sử)',
      description: 'Khác Kho giá: không lọc is_active. NCC phải thuộc bộ phận của người dùng.',
      permissions: [
        Permission.PriceSheetView,
        Permission.PriceView,
        Permission.PriceManage,
        Permission.QuotationManage,
      ],
      request: { query: SupplierPriceQuerySchema },
      response: { status: 200, schema: SupplierPricesSchema },
      handler: async ({ user, query }) => {
        await access.supplier(user.id, query.supplierId);
        return pricesRepository.listBySupplier(ctx.db, query.supplierId);
      },
    }),
  ];
}
