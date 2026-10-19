import { z } from '../../docs/zod.js';
import { PaginationQuerySchema, paginatedSchema } from '../../shared/http/pagination.js';

export const UserStatusSchema = z.enum(['ACTIVE', 'LOCKED', 'INACTIVE']).openapi('UserStatus');

const RefSchema = z.object({ id: z.number().int(), code: z.string(), name: z.string() });

export const UserSchema = z
  .object({
    id: z.number().int(),
    employeeCode: z.string().openapi({ example: 'SALE-02' }),
    // DB 57 bảng: user cũ chỉ có full_name, first/last có thể NULL (09a không tự tách họ/tên).
    firstName: z.string().nullable(),
    middleName: z.string().nullable(),
    lastName: z.string().nullable(),
    email: z.string(),
    status: UserStatusSchema,
    lastLoginAt: z.string().nullable().openapi({ format: 'date-time' }),
    createdAt: z.string().openapi({ format: 'date-time' }),
    roles: z.array(RefSchema),
    departments: z.array(RefSchema),
  })
  .openapi('User');

export const UserListQuerySchema = PaginationQuerySchema.extend({
  search: z.string().trim().min(1).optional().openapi({ description: 'Tìm theo mã, tên, email' }),
  status: UserStatusSchema.optional(),
  role: z.string().trim().min(1).optional().openapi({ description: 'Lọc theo mã vai trò (role.code)' }),
  department: z.string().trim().min(1).optional().openapi({ description: 'Lọc theo mã bộ phận (department.code)' }),
});
export type UserListQuery = z.output<typeof UserListQuerySchema>;

export const UserPageSchema = paginatedSchema(UserSchema, 'UserPage');

const password = () =>
  z.string().min(8, 'Mật khẩu tối thiểu 8 ký tự').max(72).openapi({ example: 'ChangeMe@2026' });

export const CreateUserBodySchema = z
  .object({
    employeeCode: z
      .string()
      .trim()
      .min(1)
      .max(50)
      .optional()
      .openapi({ example: 'SALE-02', description: 'Bỏ trống để tự sinh mã NV' }),
    firstName: z.string().trim().min(1).max(100).openapi({ example: 'Lan' }),
    middleName: z.string().trim().max(100).nullish(),
    lastName: z.string().trim().min(1).max(100).openapi({ example: 'Nguyễn' }),
    email: z.email().max(255).openapi({ example: 'lan.nguyen@bbk.local' }),
    password: password(),
    roleCodes: z.array(z.string().trim().min(1)).default([]),
    departmentCodes: z.array(z.string().trim().min(1)).default([]),
    status: UserStatusSchema.optional(),
  })
  .openapi('CreateUserBody');
export type CreateUserBody = z.output<typeof CreateUserBodySchema>;

export const UpdateUserBodySchema = z
  .object({
    firstName: z.string().trim().min(1).max(100),
    middleName: z.string().trim().max(100).nullable(),
    lastName: z.string().trim().min(1).max(100),
    email: z.email().max(255),
    password: password().openapi({ description: 'Đặt lại mật khẩu (tuỳ chọn)' }),
    roleCodes: z.array(z.string().trim().min(1)).openapi({ description: 'Thay toàn bộ vai trò theo mã' }),
    departmentCodes: z
      .array(z.string().trim().min(1))
      .openapi({ description: 'Thay toàn bộ bộ phận theo mã' }),
    status: UserStatusSchema,
  })
  .partial()
  .openapi('UpdateUserBody');
export type UpdateUserBody = z.output<typeof UpdateUserBodySchema>;

export const SetUserRolesBodySchema = z
  .object({ roleIds: z.array(z.number().int().positive()).openapi({ example: [4] }) })
  .openapi('SetUserRolesBody');

export const SetUserDepartmentsBodySchema = z
  .object({ departmentIds: z.array(z.number().int().positive()).openapi({ example: [4] }) })
  .openapi('SetUserDepartmentsBody');
