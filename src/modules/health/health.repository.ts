import { sql } from 'kysely';
import type { Executor } from '../../db/database.js';

export const healthRepository = {
  async ping(db: Executor): Promise<void> {
    await sql`select 1`.execute(db);
  },
};

export type HealthRepository = typeof healthRepository;
