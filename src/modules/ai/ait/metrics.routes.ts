import { z } from '../../../docs/zod.js';
import type { AppContext } from '../../../app-context.js';
import { defineRoute } from '../../../shared/http/route.js';
import { Permission } from '../../../shared/permissions.js';
import { metricsRepository } from './metrics.repository.js';

const query = z
  .object({
    feature: z.literal('AIT'),
    from: z.iso.date().optional(),
    to: z.iso.date().optional(),
  })
  .refine((v) => !v.from || !v.to || v.from <= v.to, 'Ngày bắt đầu phải trước ngày kết thúc');

export function aitMetricsRoutes(ctx: AppContext) {
  return [
    defineRoute({
      method: 'get',
      path: '/ai/admin/metrics',
      summary: 'Chỉ số sử dụng AI lập lịch trình',
      permissions: [Permission.UserAdmin],
      request: { query },
      response: { status: 200, schema: z.record(z.string(), z.unknown()) },
      handler: async ({ query: q }) => {
        const now = new Date();
        return metricsRepository.read(
          ctx.db,
          q.from ?? new Date(now.getTime() - 90 * 86400000).toISOString().slice(0, 10),
          q.to ?? now.toISOString().slice(0, 10),
        );
      },
    }),
  ];
}
