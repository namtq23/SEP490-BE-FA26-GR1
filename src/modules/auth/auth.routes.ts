import { rateLimit } from 'express-rate-limit';
import { AppError } from '../../shared/errors/index.js';
import { defineRoute } from '../../shared/http/route.js';
import { createMailer } from '../../shared/mailer.js';
import { createPasswordHasher, createResetTokenSigner, createTokenSigner } from '../../shared/security.js';
import { API_PREFIX, type AppModule } from '../module.js';
import { createAuthController } from './auth.controller.js';
import { authRepository } from './auth.repository.js';
import {
  ForgotPasswordBodySchema,
  ForgotPasswordResponseSchema,
  LoginBodySchema,
  LoginResponseSchema,
  MeResponseSchema,
  ResetPasswordBodySchema,
  ResetPasswordResponseSchema,
} from './auth.schemas.js';
import { createAuthService } from './auth.service.js';

export const authModule: AppModule = {
  tag: { name: 'Auth', description: 'Đăng nhập (JWT) và thông tin người dùng hiện tại' },
  basePath: API_PREFIX,
  routes: (ctx) => {
    const service = createAuthService({
      db: ctx.db,
      runInTx: ctx.runInTx,
      repo: authRepository,
      passwords: createPasswordHasher(ctx.env.BCRYPT_ROUNDS),
      tokens: createTokenSigner(ctx.env.JWT_SECRET, ctx.env.JWT_EXPIRES_IN),
      resetTokens: createResetTokenSigner(ctx.env.JWT_SECRET),
      mailer: createMailer(ctx.env, ctx.logger),
      logger: ctx.logger,
      frontendUrl: ctx.env.FRONTEND_URL,
    });
    const controller = createAuthController(service);
    const loginLimiter = rateLimit({
      windowMs: ctx.env.LOGIN_RATE_LIMIT_WINDOW_MS,
      limit: ctx.env.LOGIN_RATE_LIMIT_MAX,
      standardHeaders: 'draft-8',
      legacyHeaders: false,
      skipSuccessfulRequests: true,
      handler: (_req, _res, next) =>
        next(new AppError(429, 'TOO_MANY_REQUESTS', 'Đăng nhập sai quá nhiều lần, vui lòng thử lại sau')),
    });

    return [
      defineRoute({
        method: 'post',
        path: '/auth/login',
        summary: 'Đăng nhập bằng mã nhân viên hoặc email',
        description: 'Tài khoản LOCKED/INACTIVE bị từ chối (403). Có giới hạn số lần đăng nhập sai.',
        auth: false,
        middlewares: [loginLimiter],
        request: { body: LoginBodySchema },
        response: { status: 200, schema: LoginResponseSchema },
        handler: controller.login,
      }),
      defineRoute({
        method: 'get',
        path: '/auth/me',
        summary: 'Thông tin người dùng hiện tại + vai trò + quyền',
        response: { status: 200, schema: MeResponseSchema },
        handler: controller.me,
      }),
      defineRoute({
        method: 'post',
        path: '/auth/forgot-password',
        summary: 'Quên mật khẩu — gửi link đặt lại mật khẩu qua email',
        description:
          'Trả 404 khi email không tồn tại. Nếu tồn tại, gửi email chứa link đặt lại (JWT 15 phút).',
        auth: false,
        request: { body: ForgotPasswordBodySchema },
        response: { status: 200, schema: ForgotPasswordResponseSchema },
        handler: controller.forgotPassword,
      }),
      defineRoute({
        method: 'post',
        path: '/auth/reset-password',
        summary: 'Đặt lại mật khẩu bằng token từ email',
        description: 'Token hết hạn/sai trả 400. Đặt mật khẩu mới cho người dùng trong token.',
        auth: false,
        request: { body: ResetPasswordBodySchema },
        response: { status: 200, schema: ResetPasswordResponseSchema },
        handler: controller.resetPassword,
      }),
    ];
  },
};
