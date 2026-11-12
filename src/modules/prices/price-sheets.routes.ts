import { z } from '../../docs/zod.js';
import { IdParamSchema } from '../../docs/common.schemas.js';
import type { AppContext } from '../../app-context.js';
import { defineRoute } from '../../shared/http/route.js';
import { Permission } from '../../shared/permissions.js';
import { createPriceSheetsController } from './price-sheets.controller.js';
import { priceSheetsRepository } from './price-sheets.repository.js';
import { approvalsRepository } from './approvals.repository.js';
import * as S from './price-sheets.schemas.js';
import { createSheetAccess } from './sheet-access.js';
import { createPriceSheetsService } from './price-sheets.service.js';

const canRead = [Permission.PriceSheetView, Permission.PriceSheetManage, Permission.PriceSheetApprove];
const canWrite = [Permission.PriceSheetManage];
const byId = { params: IdParamSchema };

/** Bảng giá NCC: nháp -> gửi duyệt -> duyệt/trả về, version hoá theo HĐ x mùa — gắn vào module prices. */
export function priceSheetRoutes(ctx: Pick<AppContext, 'db' | 'runInTx'>) {
  const c = createPriceSheetsController(
    createPriceSheetsService({
      db: ctx.db,
      runInTx: ctx.runInTx,
      repo: priceSheetsRepository,
      approvalsRepo: approvalsRepository,
    }),
    createSheetAccess(ctx.db),
  );
  return [
    defineRoute({
      method: 'get',
      path: '/price-sheets',
      summary: 'Danh sách bảng giá (lọc trạng thái/loại dịch vụ/mùa/NCC/tìm theo tên NCC)',
      permissions: canRead,
      request: { query: S.PriceSheetListQuerySchema },
      response: { status: 200, schema: S.PriceSheetListPageSchema },
      handler: c.listPriceSheets,
    }),
    defineRoute({
      method: 'get',
      path: '/price-sheets/:id',
      summary: 'Chi tiết bảng giá: mục dịch vụ, phân khúc, ô giá, bảng mùa trước, lịch sử',
      permissions: canRead,
      request: byId,
      response: { status: 200, schema: S.PriceSheetDetailSchema },
      handler: c.getPriceSheet,
    }),
    defineRoute({
      method: 'post',
      path: '/price-sheets',
      summary: 'Tạo bảng giá nháp (version 1) cho HĐ x mùa',
      permissions: canWrite,
      request: { body: S.CreatePriceSheetBodySchema },
      response: { status: 201, schema: S.PriceSheetSchema },
      handler: c.createPriceSheet,
    }),
    defineRoute({
      method: 'patch',
      path: '/price-sheets/:id',
      summary: 'Gắn/bỏ file bảng giá NCC gửi về (chỉ khi bảng giá đang DRAFT/RETURNED)',
      permissions: canWrite,
      request: { ...byId, body: S.UpdatePriceSheetBodySchema },
      response: { status: 200, schema: S.PriceSheetSchema },
      handler: c.updateSheet,
    }),
    defineRoute({
      method: 'put',
      path: '/price-sheets/:id/cells',
      summary: 'Lưu các ô giá (chỉ khi bảng giá đang DRAFT/RETURNED)',
      permissions: canWrite,
      request: { ...byId, body: S.SaveCellsBodySchema },
      response: { status: 200, schema: z.array(S.PriceSheetCellSchema) },
      handler: c.saveCells,
    }),
    defineRoute({
      method: 'get',
      path: '/price-sheets/:id/cells',
      summary: 'Ô giá hiện tại của bảng giá (dùng để xem hoặc làm nguồn sao chép)',
      permissions: canRead,
      request: byId,
      response: { status: 200, schema: z.array(S.PriceSheetCellSchema) },
      handler: c.getCells,
    }),
    defineRoute({
      method: 'post',
      path: '/price-sheets/:id/submit',
      summary: 'Gửi duyệt (yêu cầu đủ 100% ô giá, HĐ còn hiệu lực)',
      permissions: canWrite,
      request: byId,
      response: { status: 200, schema: S.PriceSheetSchema },
      handler: c.submit,
    }),
    defineRoute({
      method: 'post',
      path: '/price-sheets/:id/new-version',
      summary: 'Tạo phiên bản mới (chỉ từ bảng giá đã duyệt), copy toàn bộ ô giá',
      permissions: canWrite,
      request: byId,
      response: { status: 201, schema: S.PriceSheetSchema },
      handler: c.createNewVersion,
    }),
    defineRoute({
      method: 'get',
      path: '/price-sheets/:id/copy-sources',
      summary: 'Các bảng giá khác (không phải DRAFT) cùng NCC, dùng làm nguồn sao chép giá',
      permissions: canRead,
      request: byId,
      response: { status: 200, schema: z.array(S.CopySourceSchema) },
      handler: c.listCopySources,
    }),
    defineRoute({
      method: 'get',
      path: '/price-sheets/contracts/:id/addendum-sheets',
      summary: 'Bảng giá của các phụ lục offer thuộc một HĐ nguyên tắc — nguồn so sánh giữa các đợt',
      permissions: canRead,
      request: byId,
      response: { status: 200, schema: z.array(S.AddendumSheetSchema) },
      handler: c.listAddendumSheets,
    }),
    defineRoute({
      method: 'get',
      path: '/price-sheets/:id/history',
      summary: 'Lịch sử thao tác của bảng giá (mới nhất trước)',
      permissions: canRead,
      request: byId,
      response: { status: 200, schema: z.array(S.PriceSheetHistorySchema) },
      handler: c.history,
    }),
  ];
}
