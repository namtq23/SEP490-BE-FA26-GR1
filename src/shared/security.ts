import { createHash, randomInt } from 'node:crypto';
import bcrypt from 'bcrypt';
import jwt from 'jsonwebtoken';

export interface PasswordHasher {
  hash(plain: string): Promise<string>;
  compare(plain: string, hash: string): Promise<boolean>;
}

export function createPasswordHasher(rounds: number): PasswordHasher {
  return {
    hash: (plain) => bcrypt.hash(plain, rounds),
    compare: (plain, hash) => bcrypt.compare(plain, hash),
  };
}

export interface TokenSigner {
  sign(payload: { sub: string; code: string }): { token: string; expiresIn: string };
}

export function createTokenSigner(secret: string, expiresIn: string): TokenSigner {
  return {
    sign: (payload) => ({
      token: jwt.sign(payload, secret, {
        algorithm: 'HS256',
        expiresIn: expiresIn as NonNullable<jwt.SignOptions['expiresIn']>,
      }),
      expiresIn,
    }),
  };
}

/** Dấu gắn vào token reset: 16 ký tự đầu của sha256(passwordHash). Đổi mật khẩu thì dấu đổi, link cũ hết hiệu lực. */
export function passwordStamp(passwordHash: string): string {
  return createHash('sha256').update(passwordHash).digest('hex').slice(0, 16);
}

export interface ResetTokenPayload {
  userId: number;
  stamp: string;
}

export interface ResetTokenSigner {
  /** Sinh token ngắn hạn cho link đặt lại mật khẩu, kèm dấu của mật khẩu hiện tại (xem `passwordStamp`). */
  sign(userId: number, stamp: string): string;
  /** Trả userId + dấu nếu token hợp lệ và chưa hết hạn; null nếu sai chữ ký/hết hạn/sai payload. */
  verify(token: string): ResetTokenPayload | null;
}

/** Token đặt lại mật khẩu: ngắn hạn (mặc định 15 phút), payload `{ userId, stamp }`. */
export function createResetTokenSigner(secret: string, expiresIn = '15m'): ResetTokenSigner {
  return {
    sign: (userId, stamp) =>
      jwt.sign({ userId, stamp }, secret, {
        algorithm: 'HS256',
        expiresIn: expiresIn as NonNullable<jwt.SignOptions['expiresIn']>,
      }),
    verify: (token) => {
      try {
        const payload = jwt.verify(token, secret, { algorithms: ['HS256'] }) as {
          userId?: unknown;
          stamp?: unknown;
        };
        return typeof payload.userId === 'number' &&
          Number.isSafeInteger(payload.userId) &&
          typeof payload.stamp === 'string' &&
          payload.stamp.length > 0
          ? { userId: payload.userId, stamp: payload.stamp }
          : null;
      } catch {
        return null;
      }
    },
  };
}

const PASSWORD_UPPER = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
const PASSWORD_LOWER = 'abcdefghjkmnpqrstuvwxyz';
const PASSWORD_DIGIT = '23456789';
const PASSWORD_SYMBOL = '!@#$%&*';

/** Sinh mật khẩu tạm ngẫu nhiên, tránh ký tự dễ nhầm (0/O, 1/l/I), luôn đủ mạnh để qua validation. */
export function generateTemporaryPassword(length = 12): string {
  const all = PASSWORD_UPPER + PASSWORD_LOWER + PASSWORD_DIGIT + PASSWORD_SYMBOL;
  const chars: string[] = [PASSWORD_UPPER, PASSWORD_LOWER, PASSWORD_DIGIT, PASSWORD_SYMBOL].map(
    (set) => set[randomInt(set.length)]!,
  );
  while (chars.length < length) chars.push(all[randomInt(all.length)]!);
  for (let i = chars.length - 1; i > 0; i--) {
    const j = randomInt(i + 1);
    [chars[i], chars[j]] = [chars[j]!, chars[i]!];
  }
  return chars.join('');
}
