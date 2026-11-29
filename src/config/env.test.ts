import { describe, expect, it } from 'vitest';
import { loadEnv } from './env.js';

const base = {
  NODE_ENV: 'test',
  DATABASE_URL: 'postgres://user:pass@localhost:5999/none',
  JWT_SECRET: 'test-secret-test-secret-test-secret-123',
} as const;

describe('loadEnv — AI', () => {
  it('keeps AI off by default with spec defaults', () => {
    const env = loadEnv({ ...base });
    expect(env).toMatchObject({
      AI_ENABLED: false,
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
});
