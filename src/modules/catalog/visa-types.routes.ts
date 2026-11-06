import type { AppContext } from '../../app-context.js';
import { IdParamSchema } from '../../docs/common.schemas.js';
import { z } from '../../docs/zod.js';
import { defineRoute } from '../../shared/http/route.js';
import { Permission } from '../../shared/permissions.js';
import { visaTypesRepository } from './visa-types.repository.js';
import * as S from './visa-types.schemas.js';
import { createVisaTypesService } from './visa-types.service.js';

// Form dịch vụ visa (module Visa) cũng đọc danh mục này nên quyền xem gồm cả quyền NCC.
const canRead = [
  Permission.CatalogView,
  Permission.CatalogManage,
  Permission.UserAdmin,
  Permission.SupplierView,
  Permission.SupplierManage,
];
const canWrite = [Permission.CatalogManage, Permission.UserAdmin];
const byId = { params: IdParamSchema };

/** Cấu hình › Loại visa, gắn vào catalogModule (/api/v1/catalog/visa-types). */
export function visaTypeRoutes(ctx: Pick<AppContext, 'db' | 'runInTx'>) {
  const service = createVisaTypesService({ db: ctx.db, runInTx: ctx.runInTx, repo: visaTypesRepository });
  const P = '/catalog/visa-types';
  return [
    defineRoute({
      method: 'get',
      path: P,
      summary: 'Danh sách loại visa (kèm số dịch vụ visa đang dùng)',
      permissions: canRead,
      response: { status: 200, schema: z.array(S.VisaTypeItemSchema) },
      handler: () => service.list(),
    }),
    defineRoute({
      method: 'post',
      path: P,
      summary: 'Thêm loại visa (409 nếu trùng mã)',
      permissions: canWrite,
      request: { body: S.CreateVisaTypeBodySchema },
      response: { status: 201, schema: S.VisaTypeItemSchema },
      handler: ({ user, body }) => service.create(user.id, body),
    }),
    defineRoute({
      method: 'patch',
      path: `${P}/:id`,
      summary: 'Sửa loại visa',
      permissions: canWrite,
      request: { ...byId, body: S.UpdateVisaTypeBodySchema },
      response: { status: 200, schema: S.VisaTypeItemSchema },
      handler: ({ user, params, body }) => service.update(user.id, params.id, body),
    }),
    defineRoute({
      method: 'delete',
      path: `${P}/:id`,
      summary: 'Xoá loại visa chưa có dịch vụ visa (409 nếu đang dùng)',
      permissions: canWrite,
      request: byId,
      response: { status: 204 },
      handler: async ({ user, params }) => {
        await service.remove(user.id, params.id);
      },
    }),
  ];
}
