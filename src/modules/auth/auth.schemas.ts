import { z } from '../../docs/zod.js';

export const LoginBodySchema = z
  .object({
    login: z.string().trim().min(1).openapi({ description: 'Mã nhân viên hoặc email', example: 'QT-ADMIN' }),
    password: z.string().min(1).openapi({ example: 'Dev@123456' }),
  })
  .openapi('LoginBody');
export type LoginBody = z.output<typeof LoginBodySchema>;

export const LoginResponseSchema = z
  .object({
    accessToken: z.string(),
    tokenType: z.literal('Bearer'),
    expiresIn: z.string().openapi({ example: '8h' }),
  })
  .openapi('LoginResponse');

const RefSchema = z.object({ id: z.number().int(), code: z.string(), name: z.string() });

export const MeResponseSchema = z
  .object({
    id: z.number().int(),
    employeeCode: z.string(),
    // DB 57 bảng: user cũ chỉ có full_name, first/last có thể NULL (09a không tự tách họ/tên).
    firstName: z.string().nullable(),
    middleName: z.string().nullable(),
    lastName: z.string().nullable(),
    email: z.string(),
    status: z.string(),
    lastLoginAt: z.string().nullable().openapi({ format: 'date-time' }),
    createdAt: z.string().openapi({ format: 'date-time' }),
    roles: z.array(RefSchema),
    departments: z.array(RefSchema),
    permissions: z.array(z.string()).openapi({ example: ['quotation.manage', 'quotation.view'] }),
  })
  .openapi('Me');
