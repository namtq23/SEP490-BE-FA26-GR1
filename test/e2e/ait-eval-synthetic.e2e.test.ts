import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { loadEnv } from '../../src/config/env.js';
import { createAiCore } from '../../src/modules/ai/ai-core.js';
import { setAiClientForTests } from '../../src/modules/ai/ai-client.provider.js';
import type { PlanCandidate, PlanRules } from '../../src/modules/ai/ait/planning.types.js';
import { createFakeAiClient } from '../helpers/fake-ai-client.js';
import { runAitEvaluation } from '../ai-eval/ait/run.js';
import { createE2EContext, type E2EContext } from './setup.js';

/**
 * Mục 7–8 (08/12): seed 11 (thị trường nói tiếng Trung, cặp gần nhau, 12 yêu cầu tổng hợp) và bộ ca
 * `test/ai-eval/ait/{plans,ranking}/synthetic-*.json` chạy hết pipeline eval bằng model giả: ca dùng mã,
 * runner đổi sang id; không ca nào lỗi dữ liệu. Có key thật thì cùng bộ ca này đo được chất lượng.
 */
describe('AIT synthetic eval corpus (Chinese-speaking markets)', () => {
  let ctx: E2EContext;
  const fake = createFakeAiClient();
  const env = loadEnv({
    ...process.env,
    AI_ENABLED: 'true',
    AIT_ENABLED: 'true',
    OPENAI_API_KEY: 'test',
    OPENAI_CHAT_MODEL: 'fake',
  });
  const db = () => ctx.database.db;

  beforeAll(async () => {
    ctx = createE2EContext();
    const current = await ctx.database.pool.query('SELECT current_database() AS name');
    if (!String(current.rows[0].name).endsWith('_test')) throw new Error('AIT E2E requires *_test database');
    // Seed đổi search_path của phiên → kết nối riêng rồi huỷ (xem ait-compose.e2e.test.ts).
    const seeder = await ctx.database.pool.connect();
    try {
      for (const f of ['07_seed_quote_features', '10_seed_feedback_markets', '11_seed_ait_eval'])
        await seeder.query(readFileSync(`db/demo/${f}.sql`, 'utf8'));
    } finally {
      seeder.release(true);
    }
    setAiClientForTests(fake.client);
    // Model giả chung cho mọi chế độ: theo khung ngày, KS mỗi đêm, bữa trưa ở nhà hàng hợp chế độ ăn.
    fake.defaultChat('ItineraryPlan', (req) => {
      const input = JSON.parse(req.user.split('\nREPAIR:')[0]!) as {
        rules: PlanRules;
        candidates: PlanCandidate[];
      };
      const has = (c: PlanCandidate) => input.rules.dietary.every((t) => c.tags.includes(t));
      return fake.json({
        title: 'Nháp eval',
        days: input.rules.expectedAreas.map((d) => {
          const hotel = d.overnightAreaId
            ? input.candidates.find((c) => c.kind === 'ACCOMMODATION' && c.areaId === d.overnightAreaId)
            : undefined;
          const lunch = input.candidates.find((c) => c.kind === 'DINING' && c.areaId === d.areaId && has(c));
          const must = input.rules.musts.filter((m) => m.day === d.day);
          const sights = input.candidates.filter(
            (c) => c.kind === 'ATTRACTION' && must.some((m) => m.targetId === c.targetId),
          );
          return {
            dayNumber: d.day,
            title: `Ngày ${d.day}`,
            areaRef: `K${d.areaId}`,
            overnightAreaRef: d.overnightAreaId ? `K${d.overnightAreaId}` : null,
            items: [
              ...sights
                .slice(0, 1)
                .map((c) => ({ ref: c.ref, kind: c.kind, meals: [], note: '', source: 'CUSTOMER' })),
              ...(lunch
                ? [{ ref: lunch.ref, kind: 'DINING', meals: ['L'], note: '', source: 'DIETARY' }]
                : []),
              ...(hotel
                ? [{ ref: hotel.ref, kind: 'ACCOMMODATION', meals: [], note: '', source: 'REQUEST' }]
                : []),
            ],
            description: '',
            why: [],
          };
        }),
        assumptions: [],
        openQuestions: [],
      });
    });
    fake.defaultChat('TourSuggestionReasons', (req) =>
      fake.json({
        candidates: [...req.user.matchAll(/### tourId (\d+)/g)].map((m) => ({
          tourId: Number(m[1]),
          reason: 'Khớp tuyến',
          differences: [],
          marketNote: null,
          citations: [],
        })),
      }),
    );
  });
  afterAll(async () => {
    setAiClientForTests();
    await ctx?.database.close();
  });

  it('configures Chinese-speaking markets and their affinities', async () => {
    const markets = await db()
      .selectFrom('marketSegment')
      .select(['id', 'code', 'countries'])
      .where('code', 'in', ['DEMO-AIT-CN', 'DEMO-AIT-HK', 'DEMO-AIT-TW', 'DEMO-AIT-SG'])
      .execute();
    expect(markets.map((m) => m.code).sort()).toEqual([
      'DEMO-AIT-CN',
      'DEMO-AIT-HK',
      'DEMO-AIT-SG',
      'DEMO-AIT-TW',
    ]);
    expect(markets.find((m) => m.code === 'DEMO-AIT-HK')!.countries).toEqual(['HK', 'MO']);
    const id = (code: string) => markets.find((m) => m.code === code)!.id;
    const pair = await db()
      .selectFrom('marketAffinity')
      .select('weight')
      .where('marketA', '=', Math.min(id('DEMO-AIT-TW'), id('DEMO-AIT-HK')))
      .where('marketB', '=', Math.max(id('DEMO-AIT-TW'), id('DEMO-AIT-HK')))
      .executeTakeFirstOrThrow();
    expect(Number(pair.weight)).toBe(0.7);
  });

  it('runs every synthetic plans and ranking case end to end without data errors', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'ait-syn-'));
    const knowledge = { search: async () => [] as never };
    const run = async (set: string) => {
      const out = join(dir, `${set}.json`);
      await runAitEvaluation(
        db(),
        [
          `--set=${set}`,
          `--file=test/ai-eval/ait/${set}/synthetic-chinese-markets.json`,
          `--out=${out}`,
          '--no-fail',
        ],
        { core: createAiCore({ db: db(), env }), knowledge, env },
      );
      return JSON.parse(readFileSync(out, 'utf8'))[set];
    };
    const plans = await run('plans');
    expect(plans.rows.filter((r: { error?: string }) => r.error)).toEqual([]);
    expect(plans.summary).toMatchObject({ cases: 12, errors: 0, corpusReady: false });
    expect(plans.summary.realCases).toEqual({ FROM_CUSTOMER: 0, FROM_TEMPLATE: 0, COMPOSE: 0 });
    const ranking = await run('ranking');
    expect(ranking.rows.filter((r: { error?: string }) => r.error)).toEqual([]);
    expect(ranking.summary).toMatchObject({ cases: 4, corpusReady: false });
  });
});
