import { IdParamSchema } from '../../docs/common.schemas.js';
import type { AppContext } from '../../app-context.js';
import { defineRoute } from '../../shared/http/route.js';
import { Permission } from '../../shared/permissions.js';
import { PriceSheetVersionsSchema } from './price-sheet-versions.schemas.js';
import { createPriceSheetVersionsService } from './price-sheet-versions.service.js';
import { createSheetAccess } from './sheet-access.js';

/** Người nhập hoặc duyệt giá thấy cả bản nháp/trả về; còn lại (Sale…) chỉ thấy bản đã duyệt. */
const PRICING_STAFF = [Permission.PriceSheetManage, Permission.PriceSheetApprove];

export function priceSheetVersionRoutes(ctx: Pick<AppContext, 'db'>) {
  const service = createPriceSheetVersionsService(ctx.db);
  const access = createSheetAccess(ctx.db);
  return [
    defineRoute({
      method: 'get',
      path: '/price-sheets/suppliers/:id/versions',
      summary: 'Lịch sử phiên bản bảng giá của một NCC (UC-K03)',
      description:
        'Mọi bảng giá của NCC qua các HĐ, phụ lục offer và mùa: trạng thái, hiệu lực, người duyệt, đã có bản mới hơn chưa. Người không có quyền nhập/duyệt bảng giá chỉ thấy bản đã duyệt (kể cả đã hết hiệu lực).',
      permissions: [Permission.PriceSheetView, ...PRICING_STAFF],
      request: { params: IdParamSchema },
      response: { status: 200, schema: PriceSheetVersionsSchema },
      handler: async ({ user, params }) => {
        await access.supplier(user.id, params.id);
        const staff = PRICING_STAFF.some((p) => user.permissions.has(p));
        return service.listBySupplier(params.id, !staff);
      },
    }),
  ];
}
