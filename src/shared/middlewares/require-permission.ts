import type { RequestHandler } from 'express';
import { ForbiddenError, UnauthorizedError } from '../errors/index.js';
import type { PermissionCode } from '../permissions.js';

/** Cho qua nếu người dùng có ÍT NHẤT MỘT trong các quyền được liệt kê. */
export function requirePermission(...codes: PermissionCode[]): RequestHandler {
  return (req, _res, next) => {
    if (!req.user) throw new UnauthorizedError();
    const user = req.user;
    if (codes.length > 0 && !codes.some((c) => user.permissions.has(c))) {
      throw new ForbiddenError(undefined, { required: codes });
    }
    next();
  };
}
