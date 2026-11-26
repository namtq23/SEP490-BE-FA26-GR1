import { IdParamSchema } from '../../docs/common.schemas.js';
import { z } from '../../docs/zod.js';
import { defineRoute, type HandlerInput } from '../../shared/http/route.js';
import { Permission } from '../../shared/permissions.js';
import * as C from './quotation-collaborators.schemas.js';
import type { QuotationCollaboratorsService } from './quotation-collaborators.service.js';

const canRead = [Permission.QuotationView, Permission.QuotationManage];
const canWrite = [Permission.QuotationManage];
type Id = typeof IdParamSchema;

export function quotationCollaboratorRoutes(s: QuotationCollaboratorsService) {
  return [
    defineRoute({
      method: 'get',
      path: '/quotation-collaborator-candidates',
      summary: 'Người có thể được cấp quyền cùng sửa báo giá (tài khoản ACTIVE có quotation.manage)',
      permissions: canWrite,
      response: { status: 200, schema: z.array(C.CollaboratorCandidateSchema) },
      handler: ({ user }: HandlerInput<undefined, undefined, undefined>) => s.candidates(user.id),
    }),
    defineRoute({
      method: 'get',
      path: '/quotations/:id/collaborators',
      summary: 'Người cùng sửa của mã báo giá (áp dụng mọi phiên bản)',
      permissions: canRead,
      request: { params: IdParamSchema },
      response: { status: 200, schema: z.array(C.QuotationCollaboratorSchema) },
      handler: ({ params }: HandlerInput<Id, undefined, undefined>) => s.list(params.id),
    }),
    defineRoute({
      method: 'put',
      path: '/quotations/:id/collaborators',
      summary: 'Cấp/thu hồi quyền cùng sửa (chỉ người tạo; thay toàn bộ danh sách)',
      description:
        'Người được cấp làm được mọi thao tác trên báo giá (sửa, gửi, xác nhận, huỷ, phiên bản, dự toán) trừ xoá nháp và cấp quyền. Không gồm đoàn.',
      permissions: canWrite,
      request: { params: IdParamSchema, body: C.SetCollaboratorsBodySchema },
      response: { status: 200, schema: z.array(C.QuotationCollaboratorSchema) },
      handler: ({ user, params, body }: HandlerInput<Id, undefined, typeof C.SetCollaboratorsBodySchema>) =>
        s.set(user.id, params.id, body.userIds),
    }),
  ];
}
