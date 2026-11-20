import type { Logger } from 'pino';
import type { Executor } from '../../db/database.js';
import type { TxRunner } from '../../db/transaction.js';
import type { AuthUser } from '../../shared/auth-user.js';
import { AppError, ForbiddenError, NotFoundError, UnauthorizedError } from '../../shared/errors/index.js';
import type { Mailer } from '../../shared/mailer.js';
import { passwordStamp } from '../../shared/security.js';
import type { PasswordHasher, ResetTokenSigner, TokenSigner } from '../../shared/security.js';
import type { AuthRepository } from './auth.repository.js';
import type { ForgotPasswordBody, LoginBody, ResetPasswordBody } from './auth.schemas.js';
import { renderPasswordResetEmail } from './forgot-password-email.js';

export interface AuthServiceDeps {
  db: Executor;
  runInTx: TxRunner;
  repo: AuthRepository;
  passwords: Pick<PasswordHasher, 'compare' | 'hash'>;
  tokens: TokenSigner;
  resetTokens: ResetTokenSigner;
  mailer: Mailer;
  logger: Logger;
  frontendUrl: string;
}

const INVALID_LOGIN = 'Sai mã nhân viên/email hoặc mật khẩu';

const PASSWORD_RESET_NOT_FOUND = 'Email không tồn tại trong hệ thống';
const PASSWORD_RESET_SENT = 'Link đặt lại mật khẩu đã được gửi đến email của bạn';
const PASSWORD_RESET_INVALID = 'Link đặt lại mật khẩu không hợp lệ hoặc đã hết hạn';
const PASSWORD_RESET_SUCCESS = 'Đặt lại mật khẩu thành công';

const fullName = (u: { firstName: string; middleName: string | null; lastName: string }) =>
  [u.firstName, u.middleName, u.lastName].filter(Boolean).join(' ');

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

    async forgotPassword(input: ForgotPasswordBody) {
      const email = input.email.trim().toLowerCase();
      const user = await repo.findByEmail(db, email);
      if (!user) throw new AppError(404, 'NOT_FOUND', PASSWORD_RESET_NOT_FOUND);
      const token = deps.resetTokens.sign(user.id, passwordStamp(user.passwordHash ?? ''));
      // Gửi email (best-effort): lỗi SMTP không làm hỏng yêu cầu đặt lại mật khẩu.
      try {
        await deps.mailer.send({
          to: user.email,
          subject: 'Đặt lại mật khẩu BBK Travel',
          html: renderPasswordResetEmail({
            fullName: fullName(user),
            email: user.email,
            resetUrl: `${deps.frontendUrl.replace(/\/+$/, '')}/reset-password?token=${token}`,
          }),
        });
      } catch (error) {
        deps.logger.error({ err: error }, 'Gửi email đặt lại mật khẩu thất bại');
      }
      return { message: PASSWORD_RESET_SENT };
    },

    async resetPassword(input: ResetPasswordBody) {
      const payload = deps.resetTokens.verify(input.token);
      if (payload === null) throw new AppError(400, 'INVALID_INPUT', PASSWORD_RESET_INVALID);
      const { userId, stamp } = payload;
      // Link chỉ dùng được một lần: dấu trong token phải khớp mật khẩu hiện tại (đổi mật khẩu là dấu đổi).
      const currentHash = await repo.findPasswordHash(db, userId);
      if (currentHash === undefined || passwordStamp(currentHash ?? '') !== stamp) {
        throw new AppError(400, 'INVALID_INPUT', PASSWORD_RESET_INVALID);
      }
      const passwordHash = await deps.passwords.hash(input.newPassword);
      const updated = await runInTx(userId, (trx) =>
        repo.updatePasswordHash(trx, userId, passwordHash, currentHash),
      );
      if (!updated) throw new AppError(400, 'INVALID_INPUT', PASSWORD_RESET_INVALID);
      return { message: PASSWORD_RESET_SUCCESS };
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
