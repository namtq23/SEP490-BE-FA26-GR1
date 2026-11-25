import { sql } from 'kysely';
import { afterAll, describe, expect, it } from 'vitest';
import { z } from 'zod';
import { createAiCore } from '../../src/modules/ai/ai-core.js';
import { createFakeAiClient } from '../helpers/fake-ai-client.js';
import { createE2EContext } from './setup.js';

/** BE-AIR-01: extension, bảng AI và ai_call_log ghi thật trên DB (client AI giả). */
describe('ai core (DB)', () => {
  const { database } = createE2EContext();
  const db = database.db;
  const ref = `e2e-ai-core-${Date.now()}`;

  afterAll(async () => {
    await db.deleteFrom('aiCallLog').where('requestRef', '=', ref).execute();
    await database.close();
  });

  it('has vector + unaccent and the IMMUTABLE unaccent wrapper', async () => {
    const ext = await sql<{ extname: string }>`SELECT extname FROM pg_extension`.execute(db);
    expect(ext.rows.map((r) => r.extname)).toEqual(expect.arrayContaining(['vector', 'unaccent']));
    const r = await sql<{ v: string }>`SELECT bbk_travel.unaccent_immutable('Hạ Long Đà Nẵng') AS v`.execute(
      db,
    );
    expect(r.rows[0]?.v).toBe('Ha Long Da Nang');
  });

  it('logs each call with tokens and enforces the daily budget', async () => {
    const fake = createFakeAiClient();
    fake.defaultChat('Echo', fake.json({ ok: true }));
    const env = {
      AI_ENABLED: true,
      OPENAI_API_KEY: 'k',
      OPENAI_CHAT_MODEL: 'fake-chat',
      OPENAI_EMBEDDING_MODEL: 'fake-embed',
      AI_DAILY_TOKEN_BUDGET: 1_000_000_000,
    };
    const input = {
      feature: 'AIR_PARSE' as const,
      userId: null,
      requestRef: ref,
      system: 's',
      user: 'u',
      schemaName: 'Echo',
      schema: z.object({ ok: z.boolean() }),
    };
    await expect(createAiCore({ db, env, client: fake.client }).callModel(input)).resolves.toEqual({
      ok: true,
    });
    const rows = await db.selectFrom('aiCallLog').selectAll().where('requestRef', '=', ref).execute();
    expect(rows).toEqual([
      expect.objectContaining({ feature: 'AIR_PARSE', model: 'fake-chat', status: 'OK', inputTokens: 100 }),
    ]);

    const tight = createAiCore({ db, env: { ...env, AI_DAILY_TOKEN_BUDGET: 1 }, client: fake.client });
    await expect(tight.callModel(input)).rejects.toMatchObject({ statusCode: 429 });
    const statuses = await db
      .selectFrom('aiCallLog')
      .select('status')
      .where('requestRef', '=', ref)
      .execute();
    expect(statuses.map((s) => s.status).sort()).toEqual(['BUDGET', 'OK']);
  });
});
