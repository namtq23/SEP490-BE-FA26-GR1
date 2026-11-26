import { describe, expect, it, vi } from 'vitest';
import { z } from 'zod';
import { createFakeAiClient } from '../../../test/helpers/fake-ai-client.js';
import { fakeDb } from '../../../test/helpers/fakes.js';
import { createAiCore, type AiEnv } from './ai-core.js';
import type { AiLogRepository } from './ai-log.repository.js';
import { requireAiEnabled } from './ai-guard.js';
import { toStrictJsonSchema } from './json-schema.js';

const Answer = z.object({ city: z.string(), nights: z.number().int().min(0), note: z.string().nullable() });

function setup(env: Partial<AiEnv> = {}, used = 0) {
  const fake = createFakeAiClient();
  const logRepo = { insert: vi.fn(async () => {}), tokensUsedToday: vi.fn(async () => used) };
  const logger = { warn: vi.fn(), error: vi.fn() };
  const core = createAiCore({
    db: fakeDb,
    env: {
      AI_ENABLED: true,
      OPENAI_API_KEY: 'k',
      OPENAI_CHAT_MODEL: 'chat-model',
      OPENAI_EMBEDDING_MODEL: 'embed-model',
      AI_DAILY_TOKEN_BUDGET: 1000,
      ...env,
    },
    client: fake.client,
    logRepo: logRepo as unknown as AiLogRepository,
    logger,
  });
  const call = () =>
    core.callModel({
      feature: 'AIR_PARSE',
      userId: 7,
      requestRef: 'tour_request:1',
      system: 'sys',
      user: 'text',
      schemaName: 'Answer',
      schema: Answer,
    });
  return { fake, logRepo, logger, core, call };
}

describe('ai core', () => {
  it('returns parsed structured output and logs tokens without text', async () => {
    const { fake, logRepo, call } = setup();
    fake.queueChat(fake.json({ city: 'Hạ Long', nights: 2, note: null }));
    await expect(call()).resolves.toEqual({ city: 'Hạ Long', nights: 2, note: null });
    expect(fake.chatCalls[0]?.model).toBe('chat-model');
    expect(logRepo.insert).toHaveBeenCalledWith(fakeDb, {
      userId: 7,
      feature: 'AIR_PARSE',
      model: 'chat-model',
      requestRef: 'tour_request:1',
      inputTokens: 100,
      outputTokens: 50,
      latencyMs: expect.any(Number),
      status: 'OK',
    });
  });

  it('retries once on a schema mismatch, then fails with 502', async () => {
    const { fake, logRepo, call } = setup();
    fake.queueChat(fake.json({ city: 'X', nights: -1, note: null }));
    fake.queueChat({ content: 'not json' });
    await expect(call()).rejects.toMatchObject({ statusCode: 502 });
    expect(fake.chatCalls).toHaveLength(2);
    expect(logRepo.insert.mock.calls.map((c) => (c as unknown[])[1])).toMatchObject([
      { status: 'ERROR' },
      { status: 'ERROR', error: 'invalid JSON' },
    ]);
  });

  it('recovers when the second attempt matches the schema', async () => {
    const { fake, call } = setup();
    fake.queueChat({ content: '{' });
    fake.queueChat(fake.json({ city: 'Huế', nights: 1, note: 'ok' }));
    await expect(call()).resolves.toMatchObject({ city: 'Huế' });
  });

  it('maps a refusal to 502 and logs REFUSED', async () => {
    const { fake, logRepo, call } = setup();
    fake.queueChat({ refusal: 'no' });
    await expect(call()).rejects.toMatchObject({ statusCode: 502 });
    expect(logRepo.insert).toHaveBeenCalledWith(fakeDb, expect.objectContaining({ status: 'REFUSED' }));
  });

  it('maps a client error to 502 and logs ERROR', async () => {
    const { fake, logRepo, call } = setup();
    fake.queueChat(() => {
      throw new Error('timeout');
    });
    await expect(call()).rejects.toMatchObject({ statusCode: 502 });
    expect(logRepo.insert).toHaveBeenCalledWith(fakeDb, expect.objectContaining({ status: 'ERROR' }));
  });

  it('returns 503 when AI is disabled, before any call', async () => {
    const { fake, call } = setup({ AI_ENABLED: false });
    await expect(call()).rejects.toMatchObject({ statusCode: 503, message: 'Chức năng AI chưa bật' });
    expect(fake.chatCalls).toHaveLength(0);
  });

  it('returns 429 once the daily token budget is used up, and logs BUDGET', async () => {
    const { fake, logRepo, call } = setup({}, 1000);
    await expect(call()).rejects.toMatchObject({ statusCode: 429 });
    expect(fake.chatCalls).toHaveLength(0);
    expect(logRepo.insert).toHaveBeenCalledWith(fakeDb, expect.objectContaining({ status: 'BUDGET' }));
  });

  it('warns once a day at 80% of the budget', async () => {
    const { fake, logger, call } = setup({}, 850);
    fake.defaultChat('Answer', fake.json({ city: 'A', nights: 0, note: null }));
    await call();
    await call();
    expect(logger.warn).toHaveBeenCalledTimes(1);
  });

  it('embeds in one batch and logs EMBED', async () => {
    const { fake, logRepo, core } = setup();
    const vectors = await core.embed(['Hà Nội', 'Hạ Long']);
    expect(vectors).toHaveLength(2);
    expect(vectors[0]).toHaveLength(1536);
    expect(fake.embedCalls).toEqual([['Hà Nội', 'Hạ Long']]);
    expect(logRepo.insert).toHaveBeenCalledWith(
      fakeDb,
      expect.objectContaining({ feature: 'EMBED', model: 'embed-model', status: 'OK' }),
    );
  });
});

describe('toStrictJsonSchema', () => {
  it('marks every property required and closes objects', () => {
    const schema = toStrictJsonSchema(
      z.object({ a: z.string().max(5), b: z.object({ c: z.number().min(1).nullable() }).nullable() }),
    );
    expect(schema).toMatchObject({ type: 'object', required: ['a', 'b'], additionalProperties: false });
    expect(JSON.stringify(schema)).not.toMatch(/maxLength|minimum|\$schema/);
  });
});

describe('requireAiEnabled', () => {
  it('passes a 503 error when disabled', () => {
    const next = vi.fn();
    requireAiEnabled({ AI_ENABLED: false })({} as never, {} as never, next);
    expect(next.mock.calls[0]?.[0]).toMatchObject({ statusCode: 503 });
    requireAiEnabled({ AI_ENABLED: true })({} as never, {} as never, next);
    expect(next).toHaveBeenLastCalledWith();
  });
});
