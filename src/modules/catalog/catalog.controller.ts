import type { IdParamSchema } from '../../docs/common.schemas.js';
import type { HandlerInput } from '../../shared/http/route.js';
import type * as S from './catalog.schemas.js';
import type { CatalogService } from './catalog.service.js';

type Id = typeof IdParamSchema;
type NoInput = HandlerInput<undefined, undefined, undefined>;
type Create<B> = HandlerInput<undefined, undefined, B>;
type Update<B> = HandlerInput<Id, undefined, B>;

export function createCatalogController(s: CatalogService) {
  return {
    listDepartments: (_: NoInput) => s.listDepartments(),
    createDepartment: ({ user, body }: Create<typeof S.CreateDepartmentBodySchema>) =>
      s.createDepartment(user.id, body),
    updateDepartment: ({ user, params, body }: Update<typeof S.UpdateDepartmentBodySchema>) =>
      s.updateDepartment(user.id, params.id, body),

    listPermissions: (_: NoInput) => s.listPermissions(),
    listRoles: (_: NoInput) => s.listRoles(),
    getRole: ({ params }: HandlerInput<Id, undefined, undefined>) => s.getRole(params.id),
    createRole: ({ user, body }: Create<typeof S.CreateRoleBodySchema>) => s.createRole(user.id, body),
    updateRole: ({ user, params, body }: Update<typeof S.UpdateRoleBodySchema>) =>
      s.updateRole(user.id, params.id, body),
    setRolePermissions: ({ user, params, body }: Update<typeof S.SetRolePermissionsBodySchema>) =>
      s.setRolePermissions(user.id, params.id, body.permissionCodes),

    listSeasons: (_: NoInput) => s.listSeasons(),
    createSeason: ({ user, body }: Create<typeof S.CreateSeasonBodySchema>) => s.createSeason(user.id, body),
    updateSeason: ({ user, params, body }: Update<typeof S.UpdateSeasonBodySchema>) =>
      s.updateSeason(user.id, params.id, body),

    listMarketSegments: (_: NoInput) => s.listMarketSegments(),
    createMarketSegment: ({ user, body }: Create<typeof S.CreateMarketSegmentBodySchema>) =>
      s.createMarketSegment(user.id, body),
    updateMarketSegment: ({ user, params, body }: Update<typeof S.UpdateMarketSegmentBodySchema>) =>
      s.updateMarketSegment(user.id, params.id, body),

    setSeasonDisabled: ({ user, params, body }: Update<typeof S.SetDisabledBodySchema>) =>
      s.setSeasonDisabled(user.id, params.id, body.disabled),
    deleteSeason: ({ user, params }: HandlerInput<Id, undefined, undefined>) =>
      s.deleteSeason(user.id, params.id),

    setMarketSegmentDisabled: ({ user, params, body }: Update<typeof S.SetDisabledBodySchema>) =>
      s.setMarketSegmentDisabled(user.id, params.id, body.disabled),
    deleteMarketSegment: ({ user, params }: HandlerInput<Id, undefined, undefined>) =>
      s.deleteMarketSegment(user.id, params.id),

    listStarTiers: (_: NoInput) => s.listStarTiers(),
    createStarTier: ({ user, body }: Create<typeof S.CreateStarTierBodySchema>) =>
      s.createStarTier(user.id, body),
    updateStarTier: ({ user, params, body }: Update<typeof S.UpdateStarTierBodySchema>) =>
      s.updateStarTier(user.id, params.id, body),
    deleteStarTier: ({ user, params }: HandlerInput<Id, undefined, undefined>) =>
      s.deleteStarTier(user.id, params.id),

    listRegions: (_: NoInput) => s.listRegions(),
    listVehicleRegions: (_: NoInput) => s.listVehicleRegions(),
    getUsage: (_: NoInput) => s.getUsage(),
  };
}
