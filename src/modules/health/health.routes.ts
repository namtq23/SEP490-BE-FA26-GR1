import type { AppModule } from '../module.js';
import { defineRoute } from '../../shared/http/route.js';
import { createHealthController } from './health.controller.js';
import { healthRepository } from './health.repository.js';
import { HealthResponseSchema } from './health.schemas.js';
import { createHealthService } from './health.service.js';

export const healthModule: AppModule = {
  tag: { name: 'Health', description: 'Kiểm tra sống/chết của API và kết nối DB' },
  basePath: '',
  routes: (ctx) => {
    const controller = createHealthController(createHealthService({ db: ctx.db, repo: healthRepository }));
    return [
      defineRoute({
        method: 'get',
        path: '/health',
        summary: 'Health check (ping DB)',
        description: 'Trả 503 khi không kết nối được DB.',
        auth: false,
        response: { status: 200, schema: HealthResponseSchema },
        handler: controller.check,
      }),
    ];
  },
};
