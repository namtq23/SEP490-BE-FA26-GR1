import type { Executor } from '../../db/database.js';
import type { TxRunner } from '../../db/transaction.js';
import type { AuthUser } from '../../shared/auth-user.js';
import { ForbiddenError, NotFoundError, UnauthorizedError } from '../../shared/errors/index.js';
import type { PasswordHasher, TokenSigner } from '../../shared/security.js';
import type { AuthRepository } from './auth.repository.js';
import type { LoginBody } from './auth.schemas.js';

export interface AuthServiceDeps {
  db: Executor;
  runInTx: TxRunner;
  repo: AuthRepository;
  passwords: Pick<PasswordHasher, 'compare'>;
  tokens: TokenSigner;
}

const INVALID_LOGIN = 'Sai mã nhân viên/email hoặc mật khẩu';

export function createAuthService(deps: AuthServiceDeps) {
  const { db, runInTx, repo } = deps;

  return {
    async login(input: LoginBody) {
      const user = await repo.findByLogin(db, input.login);
      if (!user?.passwordHash) throw new UnauthorizedError(INVALID_LOGIN);
      const ok = await deps.passwords.compare(input.password, user.passwordHash);
      if (!ok) throw new UnauthorizedError(INVALID_LOGIN);
      if (user.status !== 'ACTIVE') {
        throw new ForbiddenError(
          user.status === 'LOCKED' ? 'Tài khoản đang bị khoá' : 'Tài khoản đã ngừng hoạt động',
        );
      }
      await runInTx(user.id, (trx) => repo.touchLastLogin(trx, user.id));
      const { token, expiresIn } = deps.tokens.sign({ sub: String(user.id), code: user.employeeCode });
      return { accessToken: token, tokenType: 'Bearer' as const, expiresIn };
    },

    async me(userId: number) {
      const profile = await repo.findProfile(db, userId);
      if (!profile) throw new NotFoundError('người dùng', userId);
      const [roles, departments, permissions] = await Promise.all([
        repo.listRoles(db, userId),
        repo.listDepartments(db, userId),
        repo.listPermissionCodes(db, userId),
      ]);
      return { ...profile, roles, departments, permissions };
    },
  };
}

export type AuthService = ReturnType<typeof createAuthService>;

/** Dùng cho middleware authenticate: chỉ user ACTIVE, kèm tập quyền hiện tại. */
export function createAuthUserLoader(deps: { db: Executor; repo: AuthRepository }) {
  return async (userId: number): Promise<AuthUser | undefined> => {
    if (!Number.isSafeInteger(userId)) return undefined;
    const user = await deps.repo.findActiveUser(deps.db, userId);
    if (!user) return undefined;
    const permissions = await deps.repo.listPermissionCodes(deps.db, userId);
    return { id: user.id, employeeCode: user.employeeCode, permissions: new Set(permissions) };
  };
}
