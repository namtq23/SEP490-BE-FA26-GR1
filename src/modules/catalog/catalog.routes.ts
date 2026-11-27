import { IdParamSchema } from '../../docs/common.schemas.js';
import { z } from '../../docs/zod.js';
import { defineRoute } from '../../shared/http/route.js';
import { Permission } from '../../shared/permissions.js';
import { API_PREFIX, type AppModule } from '../module.js';
import { createCatalogController } from './catalog.controller.js';
import { catalogRepository } from './catalog.repository.js';
import * as S from './catalog.schemas.js';
import { createCatalogService } from './catalog.service.js';
import { contractKindRoutes } from './contract-kinds.routes.js';
import { visaTypeRoutes } from './visa-types.routes.js';
import { administrativeAreaRoutes } from './administrative-areas.routes.js';
import { countryRoutes } from './countries.routes.js';
import { exchangeRateRoutes } from './exchange-rates.routes.js';

const canRead = [Permission.CatalogView, Permission.CatalogManage, Permission.UserAdmin];
const adminOnly = [Permission.UserAdmin];
const catalogManage = [Permission.CatalogManage];
const byId = { params: IdParamSchema };
const list = (schema: z.ZodType) => ({ status: 200 as const, schema: z.array(schema) });
const one = (schema: z.ZodType, status: 200 | 201 = 200) => ({ status, schema });

export const catalogModule: AppModule = {
  tag: { name: 'Catalog', description: 'Danh mục nền: bộ phận, vai trò & quyền, mùa, phân khúc thị trường' },
  basePath: API_PREFIX,
  routes: (ctx) => {
    const c = createCatalogController(
      createCatalogService({ db: ctx.db, runInTx: ctx.runInTx, repo: catalogRepository }),
    );
    const P = '/catalog';
    return [
      // Bộ phận
      defineRoute({
        method: 'get',
        path: `${P}/departments`,
        summary: 'Danh sách bộ phận',
        permissions: canRead,
        response: list(S.DepartmentSchema),
        handler: c.listDepartments,
      }),
      defineRoute({
        method: 'post',
        path: `${P}/departments`,
        summary: 'Tạo bộ phận',
        permissions: adminOnly,
        request: { body: S.CreateDepartmentBodySchema },
        response: one(S.DepartmentSchema, 201),
        handler: c.createDepartment,
      }),
      defineRoute({
        method: 'patch',
        path: `${P}/departments/:id`,
        summary: 'Sửa bộ phận',
        permissions: adminOnly,
        request: { ...byId, body: S.UpdateDepartmentBodySchema },
        response: one(S.DepartmentSchema),
        handler: c.updateDepartment,
      }),
      // Quyền & vai trò
      defineRoute({
        method: 'get',
        path: `${P}/permissions`,
        summary: 'Danh sách quyền',
        permissions: canRead,
        response: list(S.PermissionSchema),
        handler: c.listPermissions,
      }),
      defineRoute({
        method: 'get',
        path: `${P}/roles`,
        summary: 'Danh sách vai trò kèm quyền',
        permissions: canRead,
        response: list(S.RoleSchema),
        handler: c.listRoles,
      }),
      defineRoute({
        method: 'get',
        path: `${P}/roles/:id`,
        summary: 'Chi tiết vai trò',
        permissions: canRead,
        request: byId,
        response: one(S.RoleSchema),
        handler: c.getRole,
      }),
      defineRoute({
        method: 'post',
        path: `${P}/roles`,
        summary: 'Tạo vai trò',
        permissions: adminOnly,
        request: { body: S.CreateRoleBodySchema },
        response: one(S.RoleSchema, 201),
        handler: c.createRole,
      }),
      defineRoute({
        method: 'patch',
        path: `${P}/roles/:id`,
        summary: 'Sửa vai trò',
        permissions: adminOnly,
        request: { ...byId, body: S.UpdateRoleBodySchema },
        response: one(S.RoleSchema),
        handler: c.updateRole,
      }),
      defineRoute({
        method: 'put',
        path: `${P}/roles/:id/permissions`,
        summary: 'Gán quyền cho vai trò (thay toàn bộ)',
        permissions: adminOnly,
        request: { ...byId, body: S.SetRolePermissionsBodySchema },
        response: one(S.RoleSchema),
        handler: c.setRolePermissions,
      }),
      // Mùa
      defineRoute({
        method: 'get',
        path: `${P}/seasons`,
        summary: 'Danh sách mùa',
        permissions: canRead,
        response: list(S.SeasonSchema),
        handler: c.listSeasons,
      }),
      defineRoute({
        method: 'post',
        path: `${P}/seasons`,
        summary: 'Tạo mùa',
        permissions: catalogManage,
        request: { body: S.CreateSeasonBodySchema },
        response: one(S.SeasonSchema, 201),
        handler: c.createSeason,
      }),
      defineRoute({
        method: 'patch',
        path: `${P}/seasons/:id`,
        summary: 'Sửa mùa',
        permissions: catalogManage,
        request: { ...byId, body: S.UpdateSeasonBodySchema },
        response: one(S.SeasonSchema),
        handler: c.updateSeason,
      }),
      defineRoute({
        method: 'patch',
        path: `${P}/seasons/:id/status`,
        summary: 'Bật/tắt mùa (thay vì xoá)',
        permissions: catalogManage,
        request: { ...byId, body: S.SetDisabledBodySchema },
        response: one(S.SeasonSchema),
        handler: c.setSeasonDisabled,
      }),
      defineRoute({
        method: 'delete',
        path: `${P}/seasons/:id`,
        summary: 'Xoá mùa (chặn khi đang dùng)',
        permissions: catalogManage,
        request: byId,
        response: { status: 204 },
        handler: c.deleteSeason,
      }),
      // Phân khúc thị trường
      defineRoute({
        method: 'get',
        path: `${P}/market-segments`,
        summary: 'Danh sách phân khúc thị trường',
        permissions: canRead,
        response: list(S.MarketSegmentSchema),
        handler: c.listMarketSegments,
      }),
      defineRoute({
        method: 'post',
        path: `${P}/market-segments`,
        summary: 'Tạo phân khúc',
        permissions: catalogManage,
        request: { body: S.CreateMarketSegmentBodySchema },
        response: one(S.MarketSegmentSchema, 201),
        handler: c.createMarketSegment,
      }),
      defineRoute({
        method: 'patch',
        path: `${P}/market-segments/:id`,
        summary: 'Sửa phân khúc',
        permissions: catalogManage,
        request: { ...byId, body: S.UpdateMarketSegmentBodySchema },
        response: one(S.MarketSegmentSchema),
        handler: c.updateMarketSegment,
      }),
      defineRoute({
        method: 'patch',
        path: `${P}/market-segments/:id/status`,
        summary: 'Bật/tắt phân khúc (thay vì xoá)',
        permissions: catalogManage,
        request: { ...byId, body: S.SetDisabledBodySchema },
        response: one(S.MarketSegmentSchema),
        handler: c.setMarketSegmentDisabled,
      }),
      defineRoute({
        method: 'delete',
        path: `${P}/market-segments/:id`,
        summary: 'Xoá phân khúc (chặn khi đang dùng)',
        permissions: catalogManage,
        request: byId,
        response: { status: 204 },
        handler: c.deleteMarketSegment,
      }),
      // Hạng sao
      defineRoute({
        method: 'get',
        path: `${P}/star-tiers`,
        summary: 'Danh sách hạng sao',
        permissions: canRead,
        response: list(S.StarTierSchema),
        handler: c.listStarTiers,
      }),
      defineRoute({
        method: 'post',
        path: `${P}/star-tiers`,
        summary: 'Tạo hạng sao',
        permissions: catalogManage,
        request: { body: S.CreateStarTierBodySchema },
        response: one(S.StarTierSchema, 201),
        handler: c.createStarTier,
      }),
      defineRoute({
        method: 'patch',
        path: `${P}/star-tiers/:id`,
        summary: 'Sửa hạng sao',
        permissions: catalogManage,
        request: { ...byId, body: S.UpdateStarTierBodySchema },
        response: one(S.StarTierSchema),
        handler: c.updateStarTier,
      }),
      defineRoute({
        method: 'delete',
        path: `${P}/star-tiers/:id`,
        summary: 'Xoá hạng sao (chặn khi đang dùng)',
        permissions: catalogManage,
        request: byId,
        response: { status: 204 },
        handler: c.deleteStarTier,
      }),
      // Khu vực & mức dùng
      defineRoute({
        method: 'get',
        path: `${P}/regions`,
        summary: 'Danh sách khu vực (quốc gia)',
        permissions: canRead,
        response: list(S.RegionSchema),
        handler: c.listRegions,
      }),
      defineRoute({
        method: 'get',
        path: `${P}/vehicle-regions`,
        summary: 'Danh sách vùng miền (vận chuyển)',
        permissions: canRead,
        response: list(S.VehicleRegionSchema),
        handler: c.listVehicleRegions,
      }),
      defineRoute({
        method: 'get',
        path: `${P}/usage`,
        summary: 'Mức dùng của mùa / phân khúc / hạng sao',
        permissions: canRead,
        response: one(S.CatalogUsageSchema),
        handler: c.getUsage,
      }),
      ...contractKindRoutes(ctx),
      ...visaTypeRoutes(ctx),
      ...administrativeAreaRoutes(ctx),
      ...countryRoutes(ctx),
      ...exchangeRateRoutes(ctx),
    ];
  },
};
