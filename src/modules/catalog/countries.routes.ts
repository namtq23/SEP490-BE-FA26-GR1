import { IdParamSchema } from '../../docs/common.schemas.js';
import { z } from '../../docs/zod.js';
import type { AppContext } from '../../app-context.js';
import { defineRoute } from '../../shared/http/route.js';
import { Permission } from '../../shared/permissions.js';
import { createAddressSuggester } from './address-suggestions.js';
import { createCountriesController } from './countries.controller.js';
import { countriesRepository } from './countries.repository.js';
import * as S from './countries.schemas.js';
import { createCountriesService } from './countries.service.js';

const canRead = [
  Permission.CatalogView,
  Permission.CatalogManage,
  Permission.UserAdmin,
  Permission.SupplierView,
  Permission.SupplierManage,
];
const canWrite = [Permission.CatalogManage, Permission.UserAdmin];
const byId = { params: IdParamSchema };

/** Quản trị › Khu vực (quốc gia) — BE-CAT-25…28. Gắn vào catalogModule (/api/v1/catalog/countries). */
export function countryRoutes(ctx: AppContext) {
  const c = createCountriesController(
    createCountriesService({
      db: ctx.db,
      runInTx: ctx.runInTx,
      repo: countriesRepository,
      suggestAddress: createAddressSuggester(ctx.env, fetch, (obj, msg) => ctx.logger.warn(obj, msg)),
    }),
  );
  const P = '/catalog/countries';
  return [
    defineRoute({
      method: 'get',
      path: '/catalog/address-suggestions',
      summary: 'Gợi ý địa chỉ theo khu vực (VN: Goong, nước khác: OpenStreetMap) — form NCC',
      permissions: canRead,
      request: { query: S.AddressSuggestionQuerySchema },
      response: { status: 200, schema: z.array(S.AddressSuggestionSchema) },
      handler: c.addressSuggestions,
    }),
    defineRoute({
      method: 'get',
      path: P,
      summary: 'Khu vực (quốc gia) đã thêm — phân trang, tìm kiếm, kèm số NCC',
      permissions: canRead,
      request: { query: S.CountryListQuerySchema },
      response: { status: 200, schema: S.CountryPageSchema },
      handler: c.list,
    }),
    // Khai báo trước `${P}/:id`.
    defineRoute({
      method: 'get',
      path: `${P}/reference`,
      summary: 'Danh sách quốc gia chuẩn ISO 3166-1 để chọn khi thêm khu vực (đánh dấu nước đã thêm)',
      permissions: canWrite,
      request: { query: S.CountryReferenceQuerySchema },
      response: { status: 200, schema: z.array(S.CountryReferenceSchema) },
      handler: c.reference,
    }),
    defineRoute({
      method: 'post',
      path: P,
      summary: 'Thêm khu vực từ danh sách quốc gia chuẩn',
      permissions: canWrite,
      request: { body: S.CreateCountryBodySchema },
      response: { status: 201, schema: S.CountrySchema },
      handler: c.create,
    }),
    defineRoute({
      method: 'patch',
      path: `${P}/:id`,
      summary: 'Đổi tên hiển thị khu vực',
      permissions: canWrite,
      request: { ...byId, body: S.UpdateCountryBodySchema },
      response: { status: 200, schema: S.CountrySchema },
      handler: c.update,
    }),
    defineRoute({
      method: 'delete',
      path: `${P}/:id`,
      summary: 'Xoá khu vực chưa được NCC / tỉnh thành / địa chỉ dùng (409 nếu đang dùng)',
      permissions: canWrite,
      request: byId,
      response: { status: 204 },
      handler: c.remove,
    }),
  ];
}
