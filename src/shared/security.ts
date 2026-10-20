import { randomInt } from 'node:crypto';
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
