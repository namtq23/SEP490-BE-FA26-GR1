import type { Executor } from '../../db/database.js';
import type { TxRunner } from '../../db/transaction.js';
import { BusinessRuleError, NotFoundError } from '../../shared/errors/index.js';
import { toPage, type PageRequest } from '../../shared/http/pagination.js';
import type { PasswordHasher } from '../../shared/security.js';
import type { UsersRepository } from './users.repository.js';
import type { CreateUserBody, UpdateUserBody, UserListQuery } from './users.schemas.js';

export interface UsersServiceDeps {
  db: Executor;
  runInTx: TxRunner;
  repo: UsersRepository;
  passwords: Pick<PasswordHasher, 'hash'>;
}

export function createUsersService(deps: UsersServiceDeps) {
  const { db, runInTx, repo } = deps;

  async function attachRelations<T extends { id: number }>(executor: Executor, users: T[]) {
    const ids = users.map((u) => u.id);
    const [roles, departments] = await Promise.all([
      repo.listRoles(executor, ids),
      repo.listDepartments(executor, ids),
    ]);
    return users.map((u) => ({
      ...u,
      roles: roles.filter((r) => r.userId === u.id).map(({ userId: _u, ...r }) => r),
      departments: departments.filter((d) => d.userId === u.id).map(({ userId: _u, ...d }) => d),
    }));
  }

  async function get(id: number, executor: Executor = db) {
    const user = await repo.findById(executor, id);
    if (!user) throw new NotFoundError('người dùng', id);
    const [withRelations] = await attachRelations(executor, [user]);
    return withRelations!;
  }

  async function setStatus(actorId: number, id: number, status: 'ACTIVE' | 'LOCKED') {
    if (status === 'LOCKED' && actorId === id)
      throw new BusinessRuleError('Không thể tự khoá tài khoản của mình');
    return runInTx(actorId, async (trx) => {
      if (!(await repo.update(trx, id, { status }))) throw new NotFoundError('người dùng', id);
      return get(id, trx);
    });
  }

  return {
    get,

    async list(query: UserListQuery & PageRequest) {
      const { rows, total } = await repo.list(db, query);
      return toPage(await attachRelations(db, rows), total, query);
    },

    async create(actorId: number, input: CreateUserBody) {
      const { password, roleCodes, departmentCodes, status, employeeCode, ...profile } = input;
      const passwordHash = await deps.passwords.hash(password);
      return runInTx(actorId, async (trx) => {
        const [roleIds, departmentIds, generatedCode] = await Promise.all([
          repo.findRoleIdsByCodes(trx, roleCodes),
          repo.findDepartmentIdsByCodes(trx, departmentCodes),
          employeeCode ?? repo.nextEmployeeCode(trx),
        ]);
        const id = await repo.insert(trx, {
          employeeCode: generatedCode,
          ...profile,
          middleName: profile.middleName ?? null,
          passwordHash,
          ...(status ? { status } : {}),
        });
        await repo.replaceRoles(trx, id, roleIds);
        await repo.replaceDepartments(trx, id, departmentIds);
        return get(id, trx);
      });
    },

    async update(actorId: number, id: number, input: UpdateUserBody) {
      const { password, roleCodes, departmentCodes, status, ...profile } = input;
      if (status && status !== 'ACTIVE' && actorId === id)
        throw new BusinessRuleError('Không thể tự khoá tài khoản của mình');
      const passwordHash = password ? await deps.passwords.hash(password) : undefined;
      return runInTx(actorId, async (trx) => {
        if (!(await repo.update(trx, id, { ...profile, passwordHash })))
          throw new NotFoundError('người dùng', id);
        if (roleCodes) {
          await repo.replaceRoles(trx, id, await repo.findRoleIdsByCodes(trx, roleCodes));
        }
        if (departmentCodes) {
          await repo.replaceDepartments(trx, id, await repo.findDepartmentIdsByCodes(trx, departmentCodes));
        }
        if (status) await repo.update(trx, id, { status });
        return get(id, trx);
      });
    },

    lock: (actorId: number, id: number) => setStatus(actorId, id, 'LOCKED'),
    unlock: (actorId: number, id: number) => setStatus(actorId, id, 'ACTIVE'),

    async setRoles(actorId: number, id: number, roleIds: number[]) {
      return runInTx(actorId, async (trx) => {
        await get(id, trx);
        await repo.replaceRoles(trx, id, [...new Set(roleIds)]);
        return get(id, trx);
      });
    },

    async setDepartments(actorId: number, id: number, departmentIds: number[]) {
      return runInTx(actorId, async (trx) => {
        await get(id, trx);
        await repo.replaceDepartments(trx, id, [...new Set(departmentIds)]);
        return get(id, trx);
      });
    },
  };
}

export type UsersService = ReturnType<typeof createUsersService>;
