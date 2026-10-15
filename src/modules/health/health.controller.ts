import type { HandlerInput } from '../../shared/http/route.js';
import type { HealthService } from './health.service.js';

export function createHealthController(service: HealthService) {
  return {
    async check({ res }: HandlerInput<undefined, undefined, undefined>) {
      const result = await service.check();
      if (result.db === 'down') res.status(503).json(result);
      return result;
    },
  };
}
