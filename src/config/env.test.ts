import { describe, expect, it } from 'vitest';
import { loadEnv } from './env.js';

const base = {
  NODE_ENV: 'test',
  DATABASE_URL: 'postgres://user:pass@localhost:5999/none',
  JWT_SECRET: 'test-secret-test-secret-test-secret-123',
} as const;

describe('loadEnv — AI', () => {
  it('treats blank AIT model overrides as fallback to the chat model', () => {
    const env = loadEnv({ ...base, AI_PLAN_MODEL: '', AI_OPINION_MODEL: '  ' });
    expect(env.AI_PLAN_MODEL).toBeUndefined();
    expect(env.AI_OPINION_MODEL).toBeUndefined();
  });
  it('keeps AI off by default with spec defaults', () => {
    const env = loadEnv({ ...base });
    expect(env).toMatchObject({
      AI_ENABLED: false,
      AIT_ENABLED: false,
      OPENAI_EMBEDDING_MODEL: 'text-embedding-3-small',
      AI_MAX_INPUT_CHARS: 12000,
      AI_DAILY_TOKEN_BUDGET: 2_000_000,
      AI_WORKER_ENABLED: true,
    });
  });

  it('requires a key and a chat model when AI is enabled', () => {
    expect(() => loadEnv({ ...base, AI_ENABLED: 'true' })).toThrow(/OPENAI_API_KEY[\s\S]*OPENAI_CHAT_MODEL/);
    const env = loadEnv({ ...base, AI_ENABLED: '1', OPENAI_API_KEY: 'k', OPENAI_CHAT_MODEL: 'm' });
    expect(env.AI_ENABLED).toBe(true);
  });

  it('lets AI_FAKE run without an OpenAI key but never in production', () => {
    const env = loadEnv({ ...base, AI_ENABLED: 'true', AI_FAKE: 'true' });
    expect(env.AI_FAKE).toBe(true);
    expect(() => loadEnv({ ...base, NODE_ENV: 'production', AI_FAKE: 'true' })).toThrow(/AI_FAKE/);
  });
});
