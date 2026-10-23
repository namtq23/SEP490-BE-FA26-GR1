import type { AppContext } from '../../app-context.js';
import { IdParamSchema } from '../../docs/common.schemas.js';
import { z } from '../../docs/zod.js';
import { defineRoute } from '../../shared/http/route.js';
import { Permission } from '../../shared/permissions.js';
import { createContractKindsController } from './contract-kinds.controller.js';
import { contractKindsRepository } from './contract-kinds.repository.js';
import * as S from './contract-kinds.schemas.js';
import { createContractKindsService } from './contract-kinds.service.js';

// Form HĐ (module Prices) cũng phải đọc được danh mục này, nên quyền xem gồm cả quyền giá.
const canRead = [
  Permission.CatalogView,
  Permission.CatalogManage,
  Permission.UserAdmin,
  Permission.PriceView,
  Permission.PriceManage,
];
const canWrite = [Permission.CatalogManage, Permission.UserAdmin];
const byId = { params: IdParamSchema };

/** Cấu hình › Loại hợp đồng — gắn vào catalogModule (/api/v1/catalog/contract-kinds). */
export function contractKindRoutes(ctx: AppContext) {
  const c = createContractKindsController(
    createContractKindsService({ db: ctx.db, runInTx: ctx.runInTx, repo: contractKindsRepository }),
  );
  const P = '/catalog/contract-kinds';
  return [
    defineRoute({
      method: 'get',
      path: P,
      summary: 'Danh sách loại hợp đồng (kèm số HĐ/phụ lục đang dùng)',
      permissions: canRead,
      response: { status: 200, schema: z.array(S.ContractKindSchema) },
      handler: c.list,
    }),
    defineRoute({
      method: 'post',
      path: P,
      summary: 'Thêm loại hợp đồng',
      permissions: canWrite,
      request: { body: S.CreateContractKindBodySchema },
      response: { status: 201, schema: S.ContractKindSchema },
      handler: c.create,
    }),
    defineRoute({
      method: 'patch',
      path: `${P}/:id`,
      summary: 'Sửa loại hợp đồng',
      permissions: canWrite,
      request: { ...byId, body: S.UpdateContractKindBodySchema },
      response: { status: 200, schema: S.ContractKindSchema },
      handler: c.update,
    }),
    defineRoute({
      method: 'patch',
      path: `${P}/:id/status`,
      summary: 'Khoá / mở lại loại hợp đồng (HĐ cũ giữ nguyên loại)',
      permissions: canWrite,
      request: { ...byId, body: S.ContractKindStatusBodySchema },
      response: { status: 200, schema: S.ContractKindSchema },
      handler: c.setStatus,
    }),
    defineRoute({
      method: 'delete',
      path: `${P}/:id`,
      summary: 'Xoá loại hợp đồng chưa được HĐ/phụ lục nào dùng (409 nếu đang dùng)',
      permissions: canWrite,
      request: byId,
      response: { status: 204 },
      handler: c.remove,
    }),
  ];
}
