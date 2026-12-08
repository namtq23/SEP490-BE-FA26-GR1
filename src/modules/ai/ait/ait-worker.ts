import type { Kysely } from 'kysely';
import type { DB } from '../../../db/database.js';
import type { TxRunner } from '../../../db/transaction.js';
import type { AiCore } from '../ai-core.js';
import { aiIndexJobRepository } from '../ai-index-job.repository.js';
import { createOpinionsService } from './opinions.service.js';
import { opinionsRepository } from './opinions.repository.js';
import { createServiceTagsService } from './service-tags.service.js';
import { createPreferencesService } from './preferences.service.js';

export const NIGHTLY_HOUR = 2;
/** Calendar day and hour in Asia/Ho_Chi_Minh, independent of the server time zone. */
export function vnClock(now: Date) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Ho_Chi_Minh',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(now);
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? '00';
  return { day: `${get('year')}-${get('month')}-${get('day')}`, hour: Number(get('hour')) };
}

export function createAitWorker(deps: {
  db: Kysely<DB>;
  core: AiCore;
  model?: string;
  warn?: (data: object, message: string) => void;
}) {
  // Background work has no user actor. Separate transaction never impersonates a quotation owner.
  const runInTx: TxRunner = (_actorId, fn) => deps.db.transaction().execute(fn);
  const opinions = createOpinionsService({ ...deps, runInTx });
  const tags = createServiceTagsService({ ...deps, runInTx });
  let recomputedDay: string | null = null;
  return {
    async runBatch() {
      const { day, hour } = vnClock(new Date());
      // §7.7: full nightly recompute at 02:00 Vietnam time (decay changes scores daily).
      if (hour >= NIGHTLY_HOUR && recomputedDay !== day) {
        await createPreferencesService({ db: deps.db, runInTx }).recompute(0);
        recomputedDay = day;
      }
      const jobs = await opinionsRepository.claim(deps.db);
      for (const job of jobs) {
        try {
          if (job.sourceType === 'FEEDBACK_OPINION') await opinions.extract(job.sourceId);
          else await tags.process(job.sourceId, 0); // system runner ignores actorId; no user FK written
          await aiIndexJobRepository.markDone(deps.db, job.id);
        } catch (err) {
          await aiIndexJobRepository.markFailed(
            deps.db,
            job.id,
            err instanceof Error ? err.message : String(err),
          );
        }
      }
      return { claimed: jobs.length };
    },
  };
}
