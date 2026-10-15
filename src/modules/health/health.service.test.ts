import { describe, expect, it } from 'vitest';
import type { Executor } from '../../db/database.js';
import { createHealthService } from './health.service.js';

const db = {} as Executor;

describe('health.service', () => {
  it('returns ok when DB ping succeeds', async () => {
    const service = createHealthService({ db, repo: { ping: async () => undefined } });
    await expect(service.check()).resolves.toMatchObject({ status: 'ok', db: 'up' });
  });

  it('returns degraded when DB ping fails', async () => {
    const service = createHealthService({
      db,
      repo: {
        ping: async () => {
          throw new Error('down');
        },
      },
    });
    await expect(service.check()).resolves.toMatchObject({ status: 'degraded', db: 'down' });
  });
});
