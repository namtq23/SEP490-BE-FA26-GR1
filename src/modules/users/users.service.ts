import type { Logger } from 'pino';
import type { Executor } from '../../db/database.js';
import type { TxRunner } from '../../db/transaction.js';
import { BusinessRuleError, NotFoundError } from '../../shared/errors/index.js';
import { toPage, type PageRequest } from '../../shared/http/pagination.js';
import type { Mailer } from '../../shared/mailer.js';
import { generateTemporaryPassword, type PasswordHasher } from '../../shared/security.js';
import { partnerOwnerRepository } from '../partners/partner-owner.repository.js';
import type { UsersRepository } from './users.repository.js';
import type { CreateUserBody, UpdateUserBody, UserListQuery } from './users.schemas.js';
import { renderWelcomeEmail } from './welcome-email.js';

export interface UsersServiceDeps {
  db: Executor;
  runInTx: TxRunner;
  repo: UsersRepository;
  passwords: Pick<PasswordHasher, 'hash'>;
  logger: Logger;
  mailer: Mailer;
  frontendUrl: string;
  /** Số mã khách user đang phụ trách (0055): còn thì không ngưng hoạt động / bỏ vai trò Sale được. */
  ownedPartnerCount?: (db: Executor, userId: number) => Promise<number>;
}

const ADMIN_ROLE_CODE = 'QUAN_TRI';
const ADMIN_PERMISSION_CODE = 'user.admin';

const fullName = (u: { firstName: string; middleName: string | null; lastName: string }) =>
  [u.firstName, u.middleName, u.lastName].filter(Boolean).join(' ');

export function createUsersService(deps: UsersServiceDeps) {
  const { db, runInTx, repo } = deps;
  const ownedPartnerCount = deps.ownedPartnerCount ?? partnerOwnerRepository.countOwnedBy;

  /** Sale nghỉ việc: Trưởng BP Thị trường phải chuyển hết mã khách trước, để không còn mã khách "mồ côi". */
  async function assertNoOwnedPartners(executor: Executor, id: number, action: string) {
    const n = await ownedPartnerCount(executor, id);
    if (n > 0)
      throw new BusinessRuleError(
        `Sale còn ${n} mã khách phụ trách: nhờ Trưởng BP Thị trường chuyển giao trước khi ${action}.`,
      );
  }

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

  /** Không biến người khác thành quản trị: chặn gán mới vai trò có quyền user.admin. */
  async function assertNoAdminGrant(executor: Executor, newRoleIds: number[]) {
    const adminRoles = await repo.rolesWithPermission(executor, newRoleIds, ADMIN_PERMISSION_CODE);
    if (adminRoles.length > 0)
      throw new BusinessRuleError('Không cấp được vai trò có quyền quản trị cho người dùng khác');
  }

  async function setStatus(actorId: number, id: number, status: 'ACTIVE' | 'LOCKED' | 'INACTIVE') {
    if (status !== 'ACTIVE' && actorId === id)
      throw new BusinessRuleError(
        status === 'LOCKED'
          ? 'Không thể tự khoá tài khoản của mình'
          : 'Không thể tự ngưng hoạt động tài khoản của mình',
      );
    return runInTx(actorId, async (trx) => {
      if (status === 'INACTIVE') await assertNoOwnedPartners(trx, id, 'ngưng hoạt động tài khoản');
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
      const { password, roleIds, departmentIds, employeeCode, ...profile } = input;
      const plainPassword = password ?? generateTemporaryPassword();
      const passwordHash = await deps.passwords.hash(plainPassword);
      const user = await runInTx(actorId, async (trx) => {
        await assertNoAdminGrant(trx, [...new Set(roleIds)]);
        const id = await repo.insert(trx, {
          ...profile,
          employeeCode: employeeCode ?? (await repo.nextEmployeeCode(trx)),
          middleName: profile.middleName ?? null,
          passwordHash,
        });
        await repo.replaceRoles(trx, id, roleIds);
        await repo.replaceDepartments(trx, id, departmentIds);
        return get(id, trx);
      });
      // Gửi email chào mừng (best-effort): lỗi SMTP không làm hỏng giao dịch tạo user.
      try {
        await deps.mailer.send({
          to: user.email,
          subject: 'Chào mừng bạn đến BBK Travel',
          html: renderWelcomeEmail({
            fullName: fullName(user),
            email: user.email,
            password: plainPassword,
            loginUrl: `${deps.frontendUrl.replace(/\/+$/, '')}/login`,
          }),
        });
      } catch (error) {
        deps.logger.error({ err: error }, 'Gửi email chào mừng thất bại');
      }
      return user;
    },

    async update(actorId: number, id: number, input: UpdateUserBody) {
      const { password, ...profile } = input;
      const passwordHash = password ? await deps.passwords.hash(password) : undefined;
      return runInTx(actorId, async (trx) => {
        if (!(await repo.update(trx, id, { ...profile, passwordHash })))
          throw new NotFoundError('người dùng', id);
        return get(id, trx);
      });
    },

    lock: (actorId: number, id: number) => setStatus(actorId, id, 'LOCKED'),
    unlock: (actorId: number, id: number) => setStatus(actorId, id, 'ACTIVE'),
    /** Ngưng hoạt động (nhân viên nghỉ): khác khoá tạm thời; mở lại bằng `unlock`. */
    deactivate: (actorId: number, id: number) => setStatus(actorId, id, 'INACTIVE'),

    async setRoles(actorId: number, id: number, roleIds: number[]) {
      return runInTx(actorId, async (trx) => {
        const target = await get(id, trx);
        // Không thêm/bớt quyền của quản trị viên khác (khi hệ thống có nhiều hơn một Quản trị).
        if (actorId !== id && target.roles.some((r) => r.code === ADMIN_ROLE_CODE))
          throw new BusinessRuleError('Không đổi được vai trò của quản trị viên khác');
        const current = target.roles.map((r) => r.id);
        await assertNoAdminGrant(
          trx,
          [...new Set(roleIds)].filter((r) => !current.includes(r)),
        );
        const saleRole = target.roles.find((r) => r.code === 'SALE');
        if (saleRole && !roleIds.includes(saleRole.id))
          await assertNoOwnedPartners(trx, id, 'bỏ vai trò Sale');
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

    async remove(actorId: number, id: number) {
      if (actorId === id) throw new BusinessRuleError('Không thể xoá tài khoản của chính mình');
      return runInTx(actorId, async (trx) => {
        // Nhật ký (audit_log) trỏ tới người đã thao tác và không được sửa/xoá → báo rõ thay vì lỗi khoá ngoại 409.
        if (await repo.hasActivity(trx, id))
          throw new BusinessRuleError(
            'Người dùng này đã có lịch sử thao tác nên không xoá vĩnh viễn được. Hãy chuyển sang Ngưng hoạt động.',
          );
        if (!(await repo.delete(trx, id))) throw new NotFoundError('người dùng', id);
      });
    },
  };
}

export type UsersService = ReturnType<typeof createUsersService>;
