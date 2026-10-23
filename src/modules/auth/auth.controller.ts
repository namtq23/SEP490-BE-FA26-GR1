import type { HandlerInput } from '../../shared/http/route.js';
import type { ForgotPasswordBodySchema, LoginBodySchema, ResetPasswordBodySchema } from './auth.schemas.js';
import type { AuthService } from './auth.service.js';

export function createAuthController(service: AuthService) {
  return {
    login: ({ body }: HandlerInput<undefined, undefined, typeof LoginBodySchema>) => service.login(body),
    me: ({ user }: HandlerInput<undefined, undefined, undefined>) => service.me(user.id),
    forgotPassword: ({ body }: HandlerInput<undefined, undefined, typeof ForgotPasswordBodySchema>) =>
      service.forgotPassword(body),
    resetPassword: ({ body }: HandlerInput<undefined, undefined, typeof ResetPasswordBodySchema>) =>
      service.resetPassword(body),
  };
}
