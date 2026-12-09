import type { Env } from '../../config/env.js';
import type { AiClient } from './ai-client.js';
import { createLocalFakeAiClient } from './fake/fake-ai.client.js';
import { createOpenAiClient } from './openai.client.js';

let override: AiClient | undefined;
let cached: { key: string; client: AiClient } | undefined;
let localFake: AiClient | undefined;

/** Test (unit/E2E) thay client thật bằng client giả; gọi không tham số để bỏ. */
export function setAiClientForTests(client?: AiClient) {
  override = client;
}

export function getAiClient(env: Pick<Env, 'OPENAI_API_KEY'> & Partial<Pick<Env, 'AI_FAKE'>>): AiClient {
  if (override) return override;
  if (env.AI_FAKE) return (localFake ??= createLocalFakeAiClient());
  const key = env.OPENAI_API_KEY ?? '';
  if (cached?.key !== key) cached = { key, client: createOpenAiClient(key) };
  return cached.client;
}
