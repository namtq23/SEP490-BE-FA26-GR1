import { z } from '../../docs/zod.js';
import { UserStatusSchema } from './users.schemas.js';

export const PermissionEffectSchema = z
  .enum(['GRANT', 'REVOKE'])
  .openapi('PermissionEffect', { description: 'GRANT = cho thêm quyền; REVOKE = bớt quyền của vai trò' });
export type PermissionEffect = z.output<typeof PermissionEffectSchema>;

export const UserPermissionOverrideSchema = z
  .object({
    code: z.string().openapi({ example: 'price.manage' }),
    name: z.string(),
    module: z.string(),
    effect: PermissionEffectSchema,
    createdBy: z.number().int().nullable(),
    createdAt: z.string().openapi({ format: 'date-time' }),
  })
  .openapi('UserPermissionOverride');

export const UserPermissionsSchema = z
  .object({
    userId: z.number().int(),
    rolePermissions: z.array(z.string()).openapi({ description: 'Quyền mặc định từ các vai trò' }),
    overrides: z.array(UserPermissionOverrideSchema),
    effectivePermissions: z
      .array(z.string())
      .openapi({ description: 'Quyền hiệu lực = quyền vai trò + GRANT − REVOKE' }),
  })
  .openapi('UserPermissions');

export const SetUserPermissionsBodySchema = z
  .object({
    overrides: z
      .array(
        z.object({
          code: z.string().trim().min(1).max(100),
          effect: PermissionEffectSchema,
        }),
      )
      .max(100)
      .openapi({ example: [{ code: 'quotation.view', effect: 'GRANT' }] }),
  })
  .openapi('SetUserPermissionsBody', {
    description: 'Thay toàn bộ quyền riêng của user. Mảng rỗng = bỏ hết quyền riêng.',
  });
export type SetUserPermissionsBody = z.output<typeof SetUserPermissionsBodySchema>;

const RefSchema = z.object({ id: z.number().int(), code: z.string(), name: z.string() });

export const UserWithOverridesSchema = z
  .object({
    id: z.number().int(),
    employeeCode: z.string(),
    firstName: z.string(),
    middleName: z.string().nullable(),
    lastName: z.string(),
    email: z.string(),
    status: UserStatusSchema,
    roles: z.array(RefSchema),
    overrides: z.array(UserPermissionOverrideSchema),
  })
  .openapi('UserWithPermissionOverrides');
