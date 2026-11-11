import type { AppContext } from '../../app-context.js';
import { defineRoute } from '../../shared/http/route.js';
import { Permission } from '../../shared/permissions.js';
import { DirectSheetsSchema } from './direct-sheets.schemas.js';
import { directSheetsRepository } from './direct-sheets.repository.js';
import { createDirectSheetsService } from './direct-sheets.service.js';
import { createSheetAccess } from './sheet-access.js';

const canRead = [Permission.PriceSheetView, Permission.PriceSheetManage, Permission.PriceSheetApprove];

/**
 * Giá nhập trực tiếp (visa, cảnh điểm) hiện trong danh sách Bảng giá như các dòng đã duyệt.
 * Phải khai báo trước `/price-sheets/:id` để "direct-prices" không bị hiểu là id.
 */
export function directSheetRoutes(ctx: Pick<AppContext, 'db'>) {
  const service = createDirectSheetsService({ db: ctx.db, repo: directSheetsRepository });
  const access = createSheetAccess(ctx.db);
  return [
    defineRoute({
      method: 'get',
      path: '/price-sheets/direct-prices',
      summary: 'Bảng giá nhập trực tiếp (visa, cảnh điểm), gom theo NCC + hợp đồng + mùa, luôn Đã duyệt',
      permissions: canRead,
      response: { status: 200, schema: DirectSheetsSchema },
      handler: async ({ user }) => service.list(await access.types(user.id)),
    }),
  ];
}
