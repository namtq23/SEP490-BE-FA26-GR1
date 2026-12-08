/* eslint-disable no-console -- manual evaluation CLI */
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Kysely, Transaction } from 'kysely';
import { pino } from 'pino';
import type { z } from 'zod';
import type { DB } from '../../../src/db/database.js';
import type { TxRunner } from '../../../src/db/transaction.js';
import { loadEnv } from '../../../src/config/env.js';
import { authRepository } from '../../../src/modules/auth/auth.repository.js';
import { createAiCore, type AiCore } from '../../../src/modules/ai/ai-core.js';
import { createKnowledgeService } from '../../../src/modules/ai/knowledge.service.js';
import { createDraftsService } from '../../../src/modules/ai/ait/drafts.service.js';
import { createPreferencesService } from '../../../src/modules/ai/ait/preferences.service.js';
import { preferencesRepository } from '../../../src/modules/ai/ait/preferences.repository.js';
import { tourRequestsRepository } from '../../../src/modules/tour-requests/tour-requests.repository.js';
import { createSuggestionsService } from '../../../src/modules/ai/suggestions/suggestions.service.js';
import { tourTemplateSource } from '../../../src/modules/ai/trips/trip-sources.js';
import { createTourPriceEstimateService } from '../../../src/modules/tours/tour-price-estimate.service.js';
import {
  AitOpinionCaseSchema,
  evaluateAitOpinion,
  summarizeAitOpinions,
} from '../../../src/modules/ai/eval/ait-eval.js';
import { aitCasesRepository } from '../../../src/modules/ai/eval/ait-cases.repository.js';
import {
  caseCodes,
  draftPlanCases,
  draftRankingCases,
  resolveCaseCodes,
} from '../../../src/modules/ai/eval/ait-cases.js';
import {
  AitPlanCaseSchema,
  AitRankingCaseSchema,
  evaluateAitPlan,
  evaluateAitRanking,
  summarizeAitPlans,
  summarizeAitRanking,
  type AitPlanRow,
  type AitRankingRow,
} from '../../../src/modules/ai/eval/ait-plans-eval.js';

const SETS = ['opinions', 'plans', 'ranking'] as const;
type SetName = (typeof SETS)[number];

/** Mỗi ca chạy trong transaction rồi rollback: eval không để lại nháp hay gợi ý trong DB. */
function rollbackRunner(db: Kysely<DB>): TxRunner {
  const ROLLBACK = Symbol('rollback');
  return async (_userId, fn) => {
    let result: Awaited<ReturnType<typeof fn>> | undefined;
    try {
      await db.transaction().execute(async (trx) => {
        result = await fn(trx);
        throw ROLLBACK;
      });
    } catch (err) {
      if (err !== ROLLBACK) throw err;
    }
    return result as Awaited<ReturnType<typeof fn>>;
  };
}

/** Đọc ca thô; ca plans/ranking có thể dùng mã thay id (đổi sang id theo DB đang chạy). */
async function loadSet<T extends z.ZodTypeAny>(
  db: Kysely<DB>,
  set: SetName,
  schema: T,
  file?: string,
): Promise<z.infer<T>[]> {
  const directory = `test/ai-eval/ait/${set}`;
  const files = file
    ? [file]
    : existsSync(directory)
      ? readdirSync(directory)
          .filter((f) => f.endsWith('.json'))
          .sort()
          .map((f) => join(directory, f))
      : [];
  const raw = files.map((f) => ({ f, rows: JSON.parse(readFileSync(f, 'utf8')) as unknown[] }));
  const all = raw.flatMap((r) => r.rows);
  const ids = set === 'opinions' ? null : await aitCasesRepository.idsByCode(db, caseCodes(all));
  const cases = raw.flatMap(({ f, rows }) => {
    const parsed = schema.array().safeParse(ids ? resolveCaseCodes(rows, ids) : rows);
    if (!parsed.success)
      throw new Error(`${f}: ${parsed.error.issues[0]?.path.join('.')} ${parsed.error.issues[0]?.message}`);
    return parsed.data as z.infer<T>[];
  });
  const seen = new Set<string>();
  for (const c of cases as { id: string }[]) {
    if (seen.has(c.id)) throw new Error(`${set}: trùng id ca đánh giá ${c.id}`);
    seen.add(c.id);
  }
  return cases;
}

/** Cả lời gọi chạy trong một transaction rồi rollback (dịch vụ đọc lại dữ liệu vừa ghi). */
async function inRollback<T>(db: Kysely<DB>, fn: (trx: Transaction<DB>) => Promise<T>): Promise<T> {
  const ROLLBACK = Symbol('rollback');
  let result: T | undefined;
  try {
    await db.transaction().execute(async (trx) => {
      result = await fn(trx);
      throw ROLLBACK;
    });
  } catch (err) {
    if (err !== ROLLBACK) throw err;
  }
  return result as T;
}

const message = (err: unknown) => (err instanceof Error ? err.message : String(err));

/**
 * `npm run ai:eval -- --suite=ait [--set=opinions,plans,ranking] [--file=...] [--limit=n] [--out=...] [--no-fail]`
 * Gọi model thật và tốn token. Không chạy trong CI hay unit test.
 */
export async function runAitEvaluation(
  db: Kysely<DB>,
  args: string[],
  /** Chỉ test truyền vào (client giả); CLI dùng model thật theo .env. */
  deps: {
    core?: AiCore;
    knowledge?: Parameters<typeof createSuggestionsService>[0]['knowledge'];
    env?: ReturnType<typeof loadEnv>;
  } = {},
) {
  const opt = (name: string) => args.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3);
  if (args.includes('--draft-cases')) return draftCases(db, opt('out') ?? 'test/ai-eval/ait/drafts');
  const sets = (opt('set')?.split(',') ?? [...SETS]) as SetName[];
  const unknown = sets.filter((s) => !SETS.includes(s));
  if (unknown.length) throw new Error(`Bộ eval không có: ${unknown.join(', ')}. Dùng ${SETS.join(', ')}.`);
  if (opt('file') && sets.length !== 1) throw new Error('--file cần đi kèm đúng một --set.');
  const limit = Number(opt('limit') ?? 0);
  const take = <T>(cases: T[]) => (limit > 0 ? cases.slice(0, limit) : cases);
  const cases = {
    opinions: sets.includes('opinions')
      ? take(await loadSet(db, 'opinions', AitOpinionCaseSchema, opt('file')))
      : [],
    plans: sets.includes('plans') ? take(await loadSet(db, 'plans', AitPlanCaseSchema, opt('file'))) : [],
    ranking: sets.includes('ranking')
      ? take(await loadSet(db, 'ranking', AitRankingCaseSchema, opt('file')))
      : [],
  };
  if (!cases.opinions.length && !cases.plans.length && !cases.ranking.length)
    throw new Error('Chưa có ca đánh giá AIT; bổ sung dữ liệu có đáp án trước khi gọi model.');

  const env = deps.env ?? loadEnv();
  if (!env.AI_ENABLED || !env.AIT_ENABLED)
    throw new Error('Cần AI_ENABLED=true, AIT_ENABLED=true và OPENAI_API_KEY hợp lệ để chạy eval AIT.');
  const core = deps.core ?? createAiCore({ db, env });
  const runInTx = rollbackRunner(db);
  const ctx = { db, env, runInTx, logger: pino({ level: 'silent' }) };
  const actors = new Map<string, number>();
  const actorId = async (code: string) => {
    if (!actors.has(code)) {
      const user = await authRepository.findByLogin(db, code);
      if (!user) throw new Error(`Không có người dùng ${code}`);
      actors.set(code, user.id);
    }
    return actors.get(code)!;
  };
  const report: Record<string, unknown> = { runAt: new Date().toISOString() };
  let failed = false;

  if (cases.opinions.length) {
    const rows = [];
    for (const c of cases.opinions) rows.push(await evaluateAitOpinion(core, c));
    const summary = summarizeAitOpinions(rows);
    report.opinions = { summary, rows };
    failed ||= !summary.qualityPassed || !summary.corpusReady;
  }

  // COMPOSE truy hồi ngày mẫu TOUR_DAY; ranking tìm tài liệu chuyến.
  const knowledge = deps.knowledge ?? createKnowledgeService({ db, core });
  if (cases.plans.length) {
    const rows: AitPlanRow[] = [];
    for (const c of cases.plans) {
      let modelCalls = 0;
      const counting: Pick<AiCore, 'callModel'> = {
        callModel: ((input: Parameters<AiCore['callModel']>[0]) => {
          if (input.feature === 'AIT_PLAN') modelCalls++;
          return core.callModel(input);
        }) as AiCore['callModel'],
      };
      try {
        const started = Date.now();
        const draft = await createDraftsService(ctx, counting, knowledge).create(
          await actorId(c.actor),
          c.tourRequestId,
          {
            mode: c.mode,
            ...(c.baseTourId ? { baseTourId: c.baseTourId } : {}),
            applyFixes: true,
          } as never,
        );
        const latencyMs = Date.now() - started;
        const reference = await preferencesRepository.entities(db, c.referenceTourId);
        rows.push(evaluateAitPlan(c, { ...draft, modelCalls, latencyMs }, reference));
      } catch (err) {
        rows.push({ id: c.id, synthetic: c.synthetic, mode: c.mode, error: message(err) });
      }
    }
    const summary = summarizeAitPlans(rows);
    report.plans = { summary, rows };
    failed ||= !summary.qualityPassed || !summary.corpusReady;
  }

  if (cases.ranking.length) {
    const preferences = createPreferencesService(ctx);
    const suggest = (userId: number, requestId: number) =>
      inRollback(db, (trx) =>
        createSuggestionsService({
          db: trx,
          runInTx: (_actor, fn) => fn(trx),
          core,
          knowledge,
          // The estimator runs its own rolled-back dry-run transaction, so it gets the root connection.
          estimator: createTourPriceEstimateService({ db }),
          templateSource: tourTemplateSource,
          marketPreferences: createPreferencesService({ db: trx, runInTx: (_actor, fn) => fn(trx) }),
        }).suggest(userId, requestId, { refresh: true, limit: 10 }),
      );
    const rows: AitRankingRow[] = [];
    for (const c of cases.ranking) {
      try {
        const request = await tourRequestsRepository.get(db, c.tourRequestId);
        if (!request) throw new Error(`Không có yêu cầu tour ${c.tourRequestId}`);
        const fit = request.marketSegmentId
          ? await preferences.tourFit(c.chosenTourId, request.marketSegmentId)
          : null;
        const started = Date.now();
        const result = await suggest(await actorId(c.actor), c.tourRequestId);
        rows.push(
          evaluateAitRanking(c, {
            tourIds: result.candidates.map((x: { tourId: number }) => x.tourId),
            latencyMs: Date.now() - started,
            fitConfidence: fit?.confidence ?? null,
          }),
        );
      } catch (err) {
        rows.push({ id: c.id, synthetic: c.synthetic, error: message(err) });
      }
    }
    const summary = summarizeAitRanking(rows);
    report.ranking = { summary, rows };
    failed ||= !summary.qualityPassed || !summary.corpusReady;
  }

  if (opt('out')) writeFileSync(opt('out')!, JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report, null, 2));
  if (!args.includes('--no-fail') && failed) process.exitCode = 1;
}

/**
 * `--draft-cases`: soạn sẵn ca plans/ranking từ DB (không gọi model, không tốn token).
 * Ghi vào thư mục nháp; nhóm rà lại rồi chuyển sang `plans/`, `ranking/`.
 */
async function draftCases(db: Kysely<DB>, directory: string) {
  const accepted = await aitCasesRepository.acceptedSuggestions(db);
  const programs = await aitCasesRepository.sentPrograms(db);
  const ranking = draftRankingCases(accepted);
  const plans = draftPlanCases(programs, accepted);
  mkdirSync(directory, { recursive: true });
  writeFileSync(join(directory, 'ranking.json'), JSON.stringify(ranking, null, 2));
  writeFileSync(join(directory, 'plans.json'), JSON.stringify(plans, null, 2));
  console.log(
    JSON.stringify({
      directory,
      ranking: ranking.length,
      plans: plans.length,
      acceptedSuggestions: accepted.length,
    }),
  );
}
