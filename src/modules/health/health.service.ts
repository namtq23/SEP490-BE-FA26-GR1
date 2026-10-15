import type { Executor } from '../../db/database.js';
import type { HealthRepository } from './health.repository.js';

export interface HealthStatus {
  status: 'ok' | 'degraded';
  db: 'up' | 'down';
  uptimeSeconds: number;
  timestamp: string;
}

export function createHealthService(deps: { db: Executor; repo: HealthRepository }) {
  return {
    async check(): Promise<HealthStatus> {
      const db = await deps.repo.ping(deps.db).then(
        () => 'up' as const,
        () => 'down' as const,
      );
      return {
        status: db === 'up' ? 'ok' : 'degraded',
        db,
        uptimeSeconds: Math.round(process.uptime()),
        timestamp: new Date().toISOString(),
      };
    },
  };
}

export type HealthService = ReturnType<typeof createHealthService>;
