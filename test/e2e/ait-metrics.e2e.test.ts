import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import request from 'supertest';
import { createE2EContext, login, type E2EContext } from './setup.js';

describe('AIT metrics on isolated migrated database', () => {
  let ctx: E2EContext;
  let token: string;
  beforeAll(async () => {
    // AIT endpoints are guarded by AI_ENABLED && AIT_ENABLED (503 otherwise); enable both for this isolated run.
    process.env.AI_ENABLED = 'true';
    process.env.AIT_ENABLED = 'true';
    // Không gọi model thật: CI không có khoá, chỉ cần cấu hình AI hợp lệ.
    process.env.OPENAI_API_KEY ||= 'test';
    process.env.OPENAI_CHAT_MODEL ||= 'fake';
    ctx = createE2EContext();
    token = await login(ctx.app, 'admin@bbk.local');
  });
  afterAll(async () => {
    await ctx?.database.close();
  });

  it('requires authentication', async () => {
    await request(ctx.app).get('/api/v1/ai/admin/metrics?feature=AIT').expect(401);
  });
  it('returns actual aggregates without calling an AI model', async () => {
    const res = await request(ctx.app)
      .get('/api/v1/ai/admin/metrics?feature=AIT&from=2026-01-01&to=2026-12-31')
      .set('authorization', `Bearer ${token}`)
      .expect(200);
    expect(res.body).toMatchObject({ from: '2026-01-01', to: '2026-12-31' });
    for (const field of ['weekly', 'operations', 'dailyUsage', 'feedbackByMarketQuarter']) {
      expect(Array.isArray(res.body[field])).toBe(true);
    }
    expect(res.body.editedServicesWithin14Days).toBeGreaterThanOrEqual(0);
  });
  it('rejects reversed date bounds', async () => {
    await request(ctx.app)
      .get('/api/v1/ai/admin/metrics?feature=AIT&from=2026-12-31&to=2026-01-01')
      .set('authorization', `Bearer ${token}`)
      .expect(400);
  });
});
