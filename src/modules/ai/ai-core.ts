import type { Logger } from 'pino';
import type { z } from 'zod';
import type { Env } from '../../config/env.js';
import type { Executor } from '../../db/database.js';
import { ServiceUnavailableError, TooManyRequestsError, UpstreamError } from '../../shared/errors/index.js';
import type { AiClient, AiFeature } from './ai-client.js';
import { getAiClient } from './ai-client.provider.js';
import { aiLogRepository, type AiLogRepository } from './ai-log.repository.js';
import { toStrictJsonSchema } from './json-schema.js';

export type AiEnv = Pick<
  Env,
  'AI_ENABLED' | 'OPENAI_API_KEY' | 'OPENAI_CHAT_MODEL' | 'OPENAI_EMBEDDING_MODEL' | 'AI_DAILY_TOKEN_BUDGET'
>;

export interface AiCoreDeps {
  db: Executor;
  env: AiEnv;
  logger?: Pick<Logger, 'warn' | 'error'>;
  /** Mặc định getAiClient(env) — test truyền client giả. */
  client?: AiClient;
  logRepo?: AiLogRepository;
  now?: () => Date;
}

export interface CallModelInput<T> {
  feature: AiFeature;
  userId: number | null;
  requestRef?: string;
  system: string;
  /** Văn bản gửi model — đã che dữ liệu cá nhân (redact) ở phía gọi. */
  user: string;
  schemaName: string;
  schema: z.ZodType<T>;
  /** Ảnh gửi kèm (data URL) — không che được dữ liệu cá nhân trong ảnh, chỉ dùng khi văn bản không đủ. */
  images?: string[];
  /** Đổi model cho lời gọi này (vd model đọc ảnh); mặc định OPENAI_CHAT_MODEL. */
  model?: string;
}

export const AI_DISABLED_MESSAGE = 'Chức năng AI chưa bật';
export const AI_BUDGET_MESSAGE = 'Đã dùng hết hạn mức AI hôm nay, thử lại ngày mai hoặc nhập tay';
export const AI_UPSTREAM_MESSAGE = 'Không đọc được yêu cầu, hãy nhập tay';
/** Model trả JSON sai schema: thử thêm 1 lần (tổng 2 lần) rồi báo 502. */
const SCHEMA_ATTEMPTS = 2;
const WARN_RATIO = 0.8;

const errorText = (err: unknown) => (err instanceof Error ? `${err.name}: ${err.message}` : String(err));

/**
 * Cổng duy nhất tới model (spec BE-AIR §5.2): kiểm AI bật, ngân sách token ngày, gọi Structured Outputs,
 * kiểm lại bằng zod và ghi ai_call_log cho mọi lần gọi (không lưu văn bản).
 */
export function createAiCore(deps: AiCoreDeps) {
  const { db, env } = deps;
  const logRepo = deps.logRepo ?? aiLogRepository;
  const now = deps.now ?? (() => new Date());
  let warnedDay: string | undefined;
  const client = () => deps.client ?? getAiClient(env);
  const chatModel = () => env.OPENAI_CHAT_MODEL ?? '';

  function assertEnabled() {
    if (!env.AI_ENABLED) throw new ServiceUnavailableError(AI_DISABLED_MESSAGE);
  }

  async function assertBudget(feature: AiFeature, model: string, userId: number | null, ref?: string) {
    const used = await logRepo.tokensUsedToday(db);
    if (used >= env.AI_DAILY_TOKEN_BUDGET) {
      await logRepo.insert(db, { userId, feature, model, status: 'BUDGET', requestRef: ref ?? null });
      throw new TooManyRequestsError(AI_BUDGET_MESSAGE);
    }
    const day = now().toISOString().slice(0, 10);
    if (used >= env.AI_DAILY_TOKEN_BUDGET * WARN_RATIO && warnedDay !== day) {
      warnedDay = day;
      deps.logger?.warn({ used, budget: env.AI_DAILY_TOKEN_BUDGET }, 'AI token budget ≥ 80% hôm nay');
    }
  }

  async function callModel<T>(input: CallModelInput<T>): Promise<T> {
    assertEnabled();
    const model = input.model ?? chatModel();
    const ref = input.requestRef ?? null;
    await assertBudget(input.feature, model, input.userId, input.requestRef);
    const jsonSchema = toStrictJsonSchema(input.schema);
    let lastError = 'unknown';
    for (let attempt = 1; attempt <= SCHEMA_ATTEMPTS; attempt++) {
      const started = Date.now();
      const base = { userId: input.userId, feature: input.feature, model, requestRef: ref };
      let res;
      try {
        res = await client().chat({
          model,
          system: input.system,
          user: input.user,
          schemaName: input.schemaName,
          jsonSchema,
          ...(input.images?.length ? { images: input.images } : {}),
        });
      } catch (err) {
        await logRepo.insert(db, {
          ...base,
          status: 'ERROR',
          latencyMs: Date.now() - started,
          error: errorText(err),
        });
        deps.logger?.error({ err: errorText(err), feature: input.feature }, 'AI call failed');
        throw new UpstreamError(AI_UPSTREAM_MESSAGE);
      }
      const usage = {
        inputTokens: Math.round(res.inputTokens),
        outputTokens: Math.round(res.outputTokens),
        latencyMs: Date.now() - started,
      };
      if (res.refusal || res.content === null) {
        await logRepo.insert(db, { ...base, ...usage, status: 'REFUSED', error: 'model refused' });
        throw new UpstreamError(AI_UPSTREAM_MESSAGE);
      }
      const parsed = safeJson(res.content);
      const checked = parsed.ok ? input.schema.safeParse(parsed.value) : undefined;
      if (checked?.success) {
        await logRepo.insert(db, { ...base, ...usage, status: 'OK' });
        return checked.data;
      }
      lastError = parsed.ok ? `schema: ${checked?.error.issues[0]?.message ?? 'invalid'}` : 'invalid JSON';
      await logRepo.insert(db, { ...base, ...usage, status: 'ERROR', error: lastError });
    }
    throw new UpstreamError(AI_UPSTREAM_MESSAGE, { reason: lastError });
  }

  /** Nhúng vector theo lô (worker, câu truy vấn). Ghi log feature EMBED. */
  async function embed(texts: string[], opts: { userId?: number | null; requestRef?: string } = {}) {
    assertEnabled();
    if (!texts.length) return [];
    const model = env.OPENAI_EMBEDDING_MODEL;
    const userId = opts.userId ?? null;
    await assertBudget('EMBED', model, userId, opts.requestRef);
    const started = Date.now();
    const base = { userId, feature: 'EMBED' as const, model, requestRef: opts.requestRef ?? null };
    try {
      const res = await client().embed(model, texts);
      await logRepo.insert(db, {
        ...base,
        inputTokens: Math.round(res.tokens),
        latencyMs: Date.now() - started,
        status: 'OK',
      });
      return res.vectors;
    } catch (err) {
      await logRepo.insert(db, {
        ...base,
        status: 'ERROR',
        latencyMs: Date.now() - started,
        error: errorText(err),
      });
      throw new UpstreamError('Không nhúng được văn bản (dịch vụ AI lỗi)');
    }
  }

  return { assertEnabled, callModel, embed, chatModel };
}

export type AiCore = ReturnType<typeof createAiCore>;

function safeJson(s: string): { ok: true; value: unknown } | { ok: false } {
  try {
    return { ok: true, value: JSON.parse(s) as unknown };
  } catch {
    return { ok: false };
  }
}
