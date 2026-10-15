import type { Executor } from '../../db/database.js';
import type { TxRunner } from '../../db/transaction.js';
import { BusinessRuleError, NotFoundError } from '../../shared/errors/index.js';
import type { CatalogRepository } from './catalog.repository.js';
import type {
  CreateMarketSegmentBody,
  CreateRoleBody,
  CreateSeasonBody,
  UpdateMarketSegmentBody,
  UpdateSeasonBody,
} from './catalog.schemas.js';

export interface CatalogServiceDeps {
  db: Executor;
  runInTx: TxRunner;
  repo: CatalogRepository;
}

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
        await getRole(id, trx);
        await repo.replaceRolePermissions(trx, id, await resolvePermissionIds(trx, codes));
        return getRole(id, trx);
      }),

    // ---- Mùa ----
    listSeasons: () => repo.listSeasons(db),
    createSeason: (actorId: number, input: CreateSeasonBody) =>
      runInTx(actorId, (trx) => repo.insertSeason(trx, input)),
    updateSeason: (actorId: number, id: number, input: UpdateSeasonBody) =>
      runInTx(actorId, async (trx) => found(await repo.updateSeason(trx, id, input), 'mùa', id)),

    // ---- Phân khúc thị trường ----
    listMarketSegments: () => repo.listMarketSegments(db),
    createMarketSegment: (actorId: number, input: CreateMarketSegmentBody) =>
      runInTx(actorId, (trx) => repo.insertMarketSegment(trx, input)),
    updateMarketSegment: (actorId: number, id: number, input: UpdateMarketSegmentBody) =>
      runInTx(actorId, async (trx) =>
        found(await repo.updateMarketSegment(trx, id, input), 'phân khúc thị trường', id),
      ),
  };
}

export type CatalogService = ReturnType<typeof createCatalogService>;
