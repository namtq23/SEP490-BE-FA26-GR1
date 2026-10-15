import type { PermissionCode } from './permissions.js';

export interface AuthUser {
  id: number;
  employeeCode: string;
  permissions: ReadonlySet<PermissionCode | string>;
}
