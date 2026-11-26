import type { RequestHandler } from 'express';
import { ServiceUnavailableError } from '../../shared/errors/index.js';
import { AI_DISABLED_MESSAGE } from './ai-core.js';

/** Gắn vào `middlewares` của mọi route AI: AI_ENABLED=false → 503 trước cả khi kiểm token/quyền. */
export function requireAiEnabled(env: { AI_ENABLED: boolean }): RequestHandler {
  return (_req, _res, next) => {
    if (!env.AI_ENABLED) next(new ServiceUnavailableError(AI_DISABLED_MESSAGE));
    else next();
  };
}
