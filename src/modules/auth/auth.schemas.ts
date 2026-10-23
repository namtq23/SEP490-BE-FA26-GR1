import { z } from '../../docs/zod.js';

export const LoginBodySchema = z
  .object({
    login: z.string().trim().min(1).openapi({ description: 'Mã nhân viên hoặc email', example: 'QT-ADMIN' }),
    password: z.string().min(1).openapi({ example: 'Dev@123456' }),
  })
  .openapi('LoginBody');
export type LoginBody = z.output<typeof LoginBodySchema>;

export const ForgotPasswordBodySchema = z
  .object({
    email: z.email().max(255).openapi({ example: 'admin@bbk.local' }),
  })
  .openapi('ForgotPasswordBody');
export type ForgotPasswordBody = z.output<typeof ForgotPasswordBodySchema>;

export const ForgotPasswordResponseSchema = z
  .object({
    message: z.string().openapi({
      example: 'Link đặt lại mật khẩu đã được gửi đến email của bạn',
    }),
  })
  .openapi('ForgotPasswordResponse');

export const ResetPasswordBodySchema = z
  .object({
    token: z.string().min(1).openapi({ description: 'JWT từ link đặt lại mật khẩu trong email' }),
    newPassword: z
      .string()
      .min(8, 'Mật khẩu tối thiểu 8 ký tự')
      .max(72)
      .openapi({ example: 'ChangeMe@2026' }),
  })
  .openapi('ResetPasswordBody');
export type ResetPasswordBody = z.output<typeof ResetPasswordBodySchema>;

export const ResetPasswordResponseSchema = z
  .object({
    message: z.string().openapi({ example: 'Đặt lại mật khẩu thành công' }),
  })
  .openapi('ResetPasswordResponse');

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
