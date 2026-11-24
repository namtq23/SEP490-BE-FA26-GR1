import type { AppContext } from '../../app-context.js';
import { IdParamSchema } from '../../docs/common.schemas.js';
import { z } from '../../docs/zod.js';
import { defineRoute } from '../../shared/http/route.js';
import { Permission as P } from '../../shared/permissions.js';
import * as S from './group-intake.schemas.js';
import { createIntakeService } from './group-intake.service.js';
import { createGroupGuestsService } from './group-guests.service.js';
export function groupIntakeRoutes(ctx: AppContext) {
  const s = createIntakeService(ctx.db, ctx.runInTx);
  const guests = createGroupGuestsService(ctx.runInTx);
  const permissions = [P.QuotationManage, P.PriceManage, P.PriceView];
  const response = { status: 200 as const, schema: z.unknown() };
  return [
    defineRoute({
      method: 'get',
      path: '/group-operations/:id/documents',
      summary: 'Tài liệu bàn giao của đoàn',
      permissions,
      request: { params: IdParamSchema },
      response,
      handler: ({ user, params }) => s.list(user.id, params.id),
    }),
    defineRoute({
      method: 'post',
      path: '/group-operations/:id/documents',
      summary: 'Đính kèm tài liệu đoàn',
      permissions,
      request: { params: IdParamSchema, body: S.IntakeDocumentInput },
      response,
      handler: ({ user, params, body }) => s.upload(user.id, params.id, body),
    }),
    defineRoute({
      method: 'get',
      path: '/group-operations/:id/documents/:documentId',
      summary: 'Tải tài liệu đoàn theo quyền',
      permissions,
      request: { params: S.DocumentParams },
      response,
      handler: ({ user, params }) => s.download(user.id, params.id, params.documentId),
    }),
    defineRoute({
      method: 'post',
      path: '/group-operations/:id/guests/import',
      summary: 'Nhân viên visa nhập danh sách đã chuẩn hoá',
      permissions: [P.PriceManage, P.PriceView],
      request: { params: IdParamSchema, body: S.GuestImportInput },
      response,
      handler: ({ user, params, body }) => guests.import(user.id, params.id, body),
    }),
  ];
}
