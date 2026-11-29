import { IdParamSchema } from '../../docs/common.schemas.js';
import { z } from '../../docs/zod.js';
import { defineRoute, type HandlerInput } from '../../shared/http/route.js';
import { Permission } from '../../shared/permissions.js';
import * as S from './partner-owner.schemas.js';
import type { PartnerOwnerService } from './partner-owner.service.js';
import { PartnerSchema } from './partners.schemas.js';

type Id = typeof IdParamSchema;

/** Gán / chuyển sale phụ trách mã khách — Trưởng BP Thị trường (specs/truong-bp-sale §6, §8). */
export function partnerOwnerRoutes(s: PartnerOwnerService) {
  return [
    defineRoute({
      method: 'get',
      path: '/partners/owner/candidates',
      summary: 'Sale đang hoạt động có thể nhận phụ trách mã khách, kèm số mã đang giữ',
      permissions: [Permission.PartnerAssign],
      response: { status: 200, schema: z.array(S.OwnerCandidateSchema) },
      handler: () => s.candidates(),
    }),
    defineRoute({
      method: 'post',
      path: '/partners/owner/bulk-transfer',
      summary: 'Chuyển toàn bộ mã khách của một sale sang sale khác (vd sale nghỉ việc), bắt buộc lý do',
      permissions: [Permission.PartnerAssign],
      request: { body: S.BulkTransferBodySchema },
      response: { status: 200, schema: S.BulkTransferResultSchema },
      handler: ({ user, body }: HandlerInput<undefined, undefined, typeof S.BulkTransferBodySchema>) =>
        s.bulkTransfer(user.id, body),
    }),
    defineRoute({
      method: 'put',
      path: '/partners/:id/owner',
      summary: 'Gán sale phụ trách (lần đầu) hoặc chuyển sang sale khác (bắt buộc lý do)',
      permissions: [Permission.PartnerAssign],
      request: { params: IdParamSchema, body: S.AssignOwnerBodySchema },
      response: { status: 200, schema: PartnerSchema },
      handler: ({ user, params, body }: HandlerInput<Id, undefined, typeof S.AssignOwnerBodySchema>) =>
        s.assign(user.id, params.id, body),
    }),
    defineRoute({
      method: 'get',
      path: '/partners/:id/owner-history',
      summary: 'Lịch sử gán / chuyển sale phụ trách, mới nhất trước',
      permissions: [Permission.PartnerAssign],
      request: { params: IdParamSchema },
      response: { status: 200, schema: z.array(S.OwnerHistoryEventSchema) },
      handler: ({ params }: HandlerInput<Id, undefined, undefined>) => s.history(params.id),
    }),
  ];
}
