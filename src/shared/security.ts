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
