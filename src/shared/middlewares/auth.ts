import type { RequestHandler } from 'express';
import jwt from 'jsonwebtoken';
import type { AuthUser } from '../auth-user.js';
import { UnauthorizedError } from '../errors/index.js';

export interface TokenPayload {
  sub: string;
  code: string;
}

export interface AuthenticateDeps {
  jwtSecret: string;
  /** Tải lại user + quyền từ DB mỗi request để khoá tài khoản/đổi quyền có hiệu lực ngay. */
  loadUser: (userId: number) => Promise<AuthUser | undefined>;
}

export function verifyToken(token: string, secret: string): TokenPayload {
  const decoded = jwt.verify(token, secret, { algorithms: ['HS256'] });
  if (typeof decoded === 'string' || typeof decoded.sub !== 'string') throw new UnauthorizedError();
  return decoded as TokenPayload;
}

export function authenticate(deps: AuthenticateDeps): RequestHandler {
  return async (req, _res, next) => {
    const header = req.get('authorization') ?? '';
    const [scheme, token] = header.split(' ');
    if (scheme?.toLowerCase() !== 'bearer' || !token) throw new UnauthorizedError();
    let payload: TokenPayload;
    try {
      payload = verifyToken(token, deps.jwtSecret);
    } catch {
      throw new UnauthorizedError();
    }
    const user = await deps.loadUser(Number(payload.sub));
    if (!user) throw new UnauthorizedError('Tài khoản không tồn tại hoặc đã bị khoá');
    req.user = user;
    next();
  };
}
