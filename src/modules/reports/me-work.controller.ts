import type { HandlerInput } from '../../shared/http/route.js';
import type { MeWorkQuerySchema } from './me-work.schemas.js';
import type { MeWorkService } from './me-work.service.js';

export function createMeWorkController(service: MeWorkService) {
  return {
    get: ({ user, query }: HandlerInput<undefined, typeof MeWorkQuerySchema, undefined>) =>
      service.get(user.id, query),
  };
}
