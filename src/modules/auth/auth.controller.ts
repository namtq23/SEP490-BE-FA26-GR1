import type { HandlerInput } from '../../shared/http/route.js';
import type { LoginBodySchema } from './auth.schemas.js';
import type { AuthService } from './auth.service.js';

export function createAuthController(service: AuthService) {
  return {
    login: ({ body }: HandlerInput<undefined, undefined, typeof LoginBodySchema>) => service.login(body),
    me: ({ user }: HandlerInput<undefined, undefined, undefined>) => service.me(user.id),
  };
}
