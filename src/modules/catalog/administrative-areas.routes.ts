import type { AppContext } from '../../app-context.js';
import { IdParamSchema } from '../../docs/common.schemas.js';
import { z } from '../../docs/zod.js';
import { defineRoute } from '../../shared/http/route.js';
import { Permission } from '../../shared/permissions.js';
import { administrativeAreasRepository } from './administrative-areas.repository.js';
import * as S from './administrative-areas.schemas.js';
import { createAdministrativeAreasService } from './administrative-areas.service.js';

const canRead = [
  Permission.CatalogView,
  Permission.CatalogManage,
  Permission.UserAdmin,
  Permission.SupplierView,
  Permission.SupplierManage,
];
const canWrite = [Permission.CatalogManage, Permission.UserAdmin];

/** Tỉnh/thành theo quốc gia — gắn vào catalogModule (/api/v1/catalog/administrative-areas). */
export function administrativeAreaRoutes(ctx: Pick<AppContext, 'db' | 'runInTx'>) {
  const service = createAdministrativeAreasService({
    db: ctx.db,
    runInTx: ctx.runInTx,
    repo: administrativeAreasRepository,
  });
  const P = '/catalog/administrative-areas';
  return [
    defineRoute({
      method: 'get',
      path: P,
      summary: 'Khu vực hành chính (tỉnh/thành), lọc theo quốc gia',
      permissions: canRead,
      request: { query: S.AdministrativeAreaListQuerySchema },
      response: { status: 200, schema: z.array(S.AdministrativeAreaSchema) },
      handler: ({ query }) => service.list(query.countryId),
    }),
    defineRoute({
      method: 'post',
      path: P,
      summary: 'Thêm khu vực hành chính (mã tự sinh từ tên nếu bỏ trống; 409 nếu trùng mã)',
      permissions: canWrite,
      request: { body: S.CreateAdministrativeAreaBodySchema },
      response: { status: 201, schema: S.AdministrativeAreaSchema },
      handler: ({ user, body }) => service.create(user.id, body),
    }),
    defineRoute({
      method: 'patch',
      path: `${P}/:id`,
      summary: 'Sửa tên khu vực (409 nếu trùng tên khu vực khác cùng quốc gia)',
      permissions: canWrite,
      request: { params: IdParamSchema, body: S.UpdateAdministrativeAreaBodySchema },
      response: { status: 200, schema: S.AdministrativeAreaSchema },
      handler: ({ user, params, body }) => service.rename(user.id, params.id, body),
    }),
    defineRoute({
      method: 'delete',
      path: `${P}/:id`,
      summary: 'Xoá khu vực chưa được dùng (409 nếu đã có miễn visa, địa chỉ, NCC hoặc khu vực con)',
      permissions: canWrite,
      request: { params: IdParamSchema },
      response: { status: 204 },
      handler: async ({ user, params }) => {
        await service.remove(user.id, params.id);
      },
    }),
  ];
}
