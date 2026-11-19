import type { Executor } from '../../db/database.js';
import type { TxRunner } from '../../db/transaction.js';
import { BusinessRuleError, NotFoundError } from '../../shared/errors/index.js';
import type { CatalogRepository } from './catalog.repository.js';
import type {
  CreateMarketSegmentBody,
  CreateRoleBody,
  CreateSeasonBody,
  CreateStarTierBody,
  UpdateMarketSegmentBody,
  UpdateSeasonBody,
  UpdateStarTierBody,
} from './catalog.schemas.js';

export interface CatalogServiceDeps {
  db: Executor;
  runInTx: TxRunner;
  repo: CatalogRepository;
}

/**
 * Bộ quyền của vai trò Quản trị không sửa được qua API: đổi nó là đổi quyền của mọi quản trị viên
 * (kể cả quản trị viên khác) và có thể khoá tất cả khỏi màn phân quyền.
 */
const ADMIN_ROLE_CODE = 'QUAN_TRI';
/** Quyền quản trị chỉ thuộc vai trò Quản trị: không gán thêm cho vai trò khác (không tạo "admin ngầm"). */
const ADMIN_PERMISSION_CODE = 'user.admin';
const GRANT_ADMIN_MESSAGE = `Không gán được quyền ${ADMIN_PERMISSION_CODE} cho vai trò khác Quản trị`;

const found = <T>(row: T | undefined, entity: string, id: number): T => {
  if (!row) throw new NotFoundError(entity, id);
  return row;
};

export function createCatalogService(deps: CatalogServiceDeps) {
  const { db, runInTx, repo } = deps;

  async function withPermissions<T extends { id: number }>(executor: Executor, roles: T[]) {
    const rows = await repo.listRolePermissionCodes(
      executor,
      roles.map((r) => r.id),
    );
    return roles.map((r) => ({
      ...r,
      permissions: rows.filter((p) => p.roleId === r.id).map((p) => p.code),
    }));
  }

  async function resolvePermissionIds(executor: Executor, codes: string[]) {
    const unique = [...new Set(codes)];
    const rows = await repo.findPermissionsByCodes(executor, unique);
    const missing = unique.filter((c) => !rows.some((r) => r.code === c));
    if (missing.length > 0)
      throw new BusinessRuleError(`Mã quyền không tồn tại: ${missing.join(', ')}`, { missing });
    return rows.map((r) => r.id);
  }

  async function getRole(id: number, executor: Executor = db) {
    const role = found(await repo.findRole(executor, id), 'vai trò', id);
    const [withPerms] = await withPermissions(executor, [role]);
    return withPerms!;
  }

  return {
    // ---- Bộ phận ----
    listDepartments: () => repo.listDepartments(db),
    createDepartment: (actorId: number, input: { code: string; name: string }) =>
      runInTx(actorId, (trx) => repo.insertDepartment(trx, input)),
    updateDepartment: (actorId: number, id: number, input: { code?: string; name?: string }) =>
      runInTx(actorId, async (trx) => found(await repo.updateDepartment(trx, id, input), 'bộ phận', id)),

    // ---- Quyền & vai trò ----
    listPermissions: () => repo.listPermissions(db),
    listRoles: async () => withPermissions(db, await repo.listRoles(db)),
    getRole,
    createRole: (actorId: number, input: CreateRoleBody) =>
      runInTx(actorId, async (trx) => {
        if (input.permissionCodes.includes(ADMIN_PERMISSION_CODE))
          throw new BusinessRuleError(GRANT_ADMIN_MESSAGE);
        const permissionIds = await resolvePermissionIds(trx, input.permissionCodes);
        const role = await repo.insertRole(trx, { code: input.code, name: input.name });
        await repo.replaceRolePermissions(trx, role.id, permissionIds);
        return getRole(role.id, trx);
      }),
    updateRole: (actorId: number, id: number, input: { code?: string; name?: string }) =>
      runInTx(actorId, async (trx) => {
        found(await repo.updateRole(trx, id, input), 'vai trò', id);
        return getRole(id, trx);
      }),
    setRolePermissions: (actorId: number, id: number, codes: string[]) =>
      runInTx(actorId, async (trx) => {
        const role = await getRole(id, trx);
        if (role.code === ADMIN_ROLE_CODE)
          throw new BusinessRuleError('Không sửa được bộ quyền của vai trò Quản trị');
        if (codes.includes(ADMIN_PERMISSION_CODE) && !role.permissions.includes(ADMIN_PERMISSION_CODE))
          throw new BusinessRuleError(GRANT_ADMIN_MESSAGE);
        await repo.replaceRolePermissions(trx, id, await resolvePermissionIds(trx, codes));
        return getRole(id, trx);
      }),

    // ---- Mùa ----
    listSeasons: () => repo.listSeasons(db),
    createSeason: (actorId: number, input: CreateSeasonBody) =>
      runInTx(actorId, async (trx) => {
        if (await repo.findSeasonByCode(trx, input.code))
          throw new BusinessRuleError(`Mã mùa ${input.code} đã có`);
        return repo.insertSeason(trx, input);
      }),
    updateSeason: (actorId: number, id: number, input: UpdateSeasonBody) =>
      runInTx(actorId, async (trx) => {
        found(await repo.findSeason(trx, id), 'mùa', id);
        if (input.code) {
          const byCode = await repo.findSeasonByCode(trx, input.code);
          if (byCode && byCode.id !== id) throw new BusinessRuleError(`Mã mùa ${input.code} đã có`);
        }
        return found(await repo.updateSeason(trx, id, input), 'mùa', id);
      }),
    setSeasonDisabled: (actorId: number, id: number, disabled: boolean) =>
      runInTx(actorId, async (trx) => found(await repo.setSeasonDisabled(trx, id, disabled), 'mùa', id)),
    deleteSeason: (actorId: number, id: number) =>
      runInTx(actorId, async (trx) => {
        found(await repo.findSeason(trx, id), 'mùa', id);
        const total = (await repo.countServicePricesBySeason(trx, [id]))[0]?.total ?? 0;
        if (total > 0) throw new BusinessRuleError(`Không xoá được: mùa đang dùng ở ${total} bảng giá`);
        await repo.deleteSeason(trx, id);
      }),

    // ---- Phân khúc thị trường ----
    listMarketSegments: () => repo.listMarketSegments(db),
    createMarketSegment: (actorId: number, input: CreateMarketSegmentBody) =>
      runInTx(actorId, async (trx) => {
        if (await repo.findMarketSegmentByCode(trx, input.code))
          throw new BusinessRuleError(`Mã phân khúc ${input.code} đã có`);
        const sortOrder = ((await repo.maxMarketSegmentSortOrder(trx))?.maxSort ?? 0) + 1;
        return repo.insertMarketSegment(trx, { ...input, sortOrder });
      }),
    updateMarketSegment: (actorId: number, id: number, input: UpdateMarketSegmentBody) =>
      runInTx(actorId, async (trx) => {
        found(await repo.findMarketSegment(trx, id), 'phân khúc thị trường', id);
        if (input.code) {
          const byCode = await repo.findMarketSegmentByCode(trx, input.code);
          if (byCode && byCode.id !== id) throw new BusinessRuleError(`Mã phân khúc ${input.code} đã có`);
        }
        return found(await repo.updateMarketSegment(trx, id, input), 'phân khúc thị trường', id);
      }),
    setMarketSegmentDisabled: (actorId: number, id: number, disabled: boolean) =>
      runInTx(actorId, async (trx) =>
        found(await repo.setMarketSegmentDisabled(trx, id, disabled), 'phân khúc thị trường', id),
      ),
    deleteMarketSegment: (actorId: number, id: number) =>
      runInTx(actorId, async (trx) => {
        found(await repo.findMarketSegment(trx, id), 'phân khúc thị trường', id);
        const [sheets, quotes] = await Promise.all([
          repo.countServicePricesBySegment(trx, [id]),
          repo.countQuotationsBySegment(trx, [id]),
        ]);
        const sheetCount = sheets[0]?.total ?? 0;
        const quoteCount = quotes[0]?.total ?? 0;
        if (sheetCount + quoteCount > 0)
          throw new BusinessRuleError(
            `Không xoá được: phân khúc đang dùng ở ${sheetCount} bảng giá, ${quoteCount} báo giá`,
          );
        await repo.deleteMarketSegment(trx, id);
      }),

    // ---- Hạng sao ----
    listStarTiers: () => repo.listStarTiers(db),
    createStarTier: (actorId: number, input: CreateStarTierBody) =>
      runInTx(actorId, async (trx) => {
        if (await repo.findStarTierByCode(trx, input.code))
          throw new BusinessRuleError(`Mã hạng ${input.code} đã có`);
        const sortOrder = ((await repo.maxStarTierSortOrder(trx))?.maxSort ?? 0) + 1;
        return repo.insertStarTier(trx, { ...input, sortOrder });
      }),
    updateStarTier: (actorId: number, id: number, input: UpdateStarTierBody) =>
      runInTx(actorId, async (trx) => {
        found(await repo.findStarTier(trx, id), 'hạng sao', id);
        if (input.code) {
          const byCode = await repo.findStarTierByCode(trx, input.code);
          if (byCode && byCode.id !== id) throw new BusinessRuleError(`Mã hạng ${input.code} đã có`);
        }
        return found(await repo.updateStarTier(trx, id, input), 'hạng sao', id);
      }),
    deleteStarTier: (actorId: number, id: number) =>
      runInTx(actorId, async (trx) => {
        const tier = found(await repo.findStarTier(trx, id), 'hạng sao', id);
        const key = `${tier.stars}:${tier.equivalentTier}`;
        const total =
          (await repo.countHotelsByTier(trx)).find((r) => `${r.starRating}:${r.equivalentTier}` === key)
            ?.total ?? 0;
        if (total > 0) throw new BusinessRuleError(`Không xoá được: hạng sao đang dùng ở ${total} khách sạn`);
        await repo.deleteStarTier(trx, id);
      }),

    // ---- Khu vực (quốc gia) ----
    listRegions: () => repo.listRegions(db),

    // ---- Vùng miền (vận chuyển) ----
    listVehicleRegions: () => repo.listVehicleRegions(db),

    // ---- Mức dùng (chặn xoá) ----
    getUsage: async () => {
      const [seasons, segments, tiers] = await Promise.all([
        repo.listSeasons(db),
        repo.listMarketSegments(db),
        repo.listStarTiers(db),
      ]);
      const [seasonCounts, sheetCounts, quoteCounts, hotelCounts] = await Promise.all([
        repo.countServicePricesBySeason(
          db,
          seasons.map((s) => s.id),
        ),
        repo.countServicePricesBySegment(
          db,
          segments.map((s) => s.id),
        ),
        repo.countQuotationsBySegment(
          db,
          segments.map((s) => s.id),
        ),
        repo.countHotelsByTier(db),
      ]);
      const bySeason = new Map(seasonCounts.map((r) => [String(r.seasonId), r.total]));
      const bySheet = new Map(sheetCounts.map((r) => [String(r.marketSegmentId), r.total]));
      const byQuote = new Map(quoteCounts.map((r) => [String(r.marketSegmentId), r.total]));
      const byTier = new Map(hotelCounts.map((r) => [`${r.starRating}:${r.equivalentTier}`, r.total]));
      return {
        seasons: Object.fromEntries(seasons.map((s) => [String(s.id), bySeason.get(String(s.id)) ?? 0])),
        segments: Object.fromEntries(
          segments.map((s) => {
            const id = String(s.id);
            return [id, { sheets: bySheet.get(id) ?? 0, quotes: byQuote.get(id) ?? 0 }];
          }),
        ),
        starTiers: Object.fromEntries(
          tiers.map((t) => [String(t.id), byTier.get(`${t.stars}:${t.equivalentTier}`) ?? 0]),
        ),
      };
    },
  };
}

export type CatalogService = ReturnType<typeof createCatalogService>;
