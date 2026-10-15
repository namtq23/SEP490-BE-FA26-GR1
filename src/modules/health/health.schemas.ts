import { z } from '../../docs/zod.js';

export const HealthResponseSchema = z
  .object({
    status: z.enum(['ok', 'degraded']),
    db: z.enum(['up', 'down']),
    uptimeSeconds: z.number().int(),
    timestamp: z.string().openapi({ example: '2026-10-12T09:00:00.000Z' }),
  })
  .openapi('HealthStatus');
