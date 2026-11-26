import { z } from '../../docs/zod.js';
import { IdParamSchema } from '../../docs/common.schemas.js';
import type { AppContext } from '../../app-context.js';
import { defineRoute } from '../../shared/http/route.js';
import { Permission } from '../../shared/permissions.js';
import { approvalsRepository } from './approvals.repository.js';
import { createApprovalsController } from './approvals.controller.js';
import * as S from './approvals.schemas.js';
import { createApprovalsService } from './approvals.service.js';
import { priceSheetsRepository } from './price-sheets.repository.js';
import { PriceSheetSchema } from './price-sheets.schemas.js';
import { createSheetAccess } from './sheet-access.js';

const canApprove = [Permission.PriceSheetApprove];
/** Xem hàng đợi: người duyệt + người xem bảng giá (vd Tổng quản theo dõi, issue #65). Hàng đợi vẫn lọc theo bộ phận. */
const canViewQueue = [Permission.PriceSheetApprove, Permission.PriceSheetView];
const byId = { params: IdParamSchema };

/** Hàng đợi duyệt bảng giá + duyệt (materialize vào service_price) / trả về — gắn vào module prices. */
export function approvalRoutes(ctx: Pick<AppContext, 'db' | 'runInTx'>) {
  const c = createApprovalsController(
    createApprovalsService({
      db: ctx.db,
      runInTx: ctx.runInTx,
      repo: approvalsRepository,
      priceSheetsRepo: priceSheetsRepository,
    }),
    createSheetAccess(ctx.db),
  );
  return [
    defineRoute({
      method: 'get',
      path: '/approvals',
      summary: 'Hàng đợi duyệt: bảng giá PENDING, chờ lâu nhất trước, kèm số ô lệch giá (xem được khi có quyền xem bảng giá)',
      permissions: canViewQueue,
      request: { query: S.ApprovalQueueQuerySchema },
      response: { status: 200, schema: z.array(S.ApprovalQueueRowSchema) },
      handler: c.queue,
    }),
    defineRoute({
      method: 'post',
      path: '/approvals/:id/approve',
      summary: 'Duyệt bảng giá: ghi giá thật vào service_price, hết hạn bản duyệt cũ cùng HĐ x mùa',
      permissions: canApprove,
      request: { ...byId, body: S.ApproveBodySchema },
      response: { status: 200, schema: PriceSheetSchema },
      handler: c.approve,
    }),
    defineRoute({
      method: 'post',
      path: '/approvals/:id/return',
      summary: 'Trả về bảng giá (bắt buộc ghi chú lý do)',
      permissions: canApprove,
      request: { ...byId, body: S.ReturnBodySchema },
      response: { status: 200, schema: PriceSheetSchema },
      handler: c.returnSheet,
    }),
  ];
}
