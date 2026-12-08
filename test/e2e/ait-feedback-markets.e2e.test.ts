import { readFileSync } from 'node:fs';
import { pino } from 'pino';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createTxRunner } from '../../src/db/transaction.js';
import { loadEnv } from '../../src/config/env.js';
import { createAiCore } from '../../src/modules/ai/ai-core.js';
import { createOpinionsService } from '../../src/modules/ai/ait/opinions.service.js';
import { createPreferencesService } from '../../src/modules/ai/ait/preferences.service.js';
import { createDraftsService } from '../../src/modules/ai/ait/drafts.service.js';
import { setAiClientForTests } from '../../src/modules/ai/ai-client.provider.js';
import { createFakeAiClient } from '../helpers/fake-ai-client.js';
import { createE2EContext, type E2EContext } from './setup.js';
import type { ItineraryPlan, PlanCandidate } from '../../src/modules/ai/ait/planning.types.js';

/** Uses only a dedicated *_test database, seeded synthetic data and a fake model. */
describe('AIT feedback → market preference → itinerary draft', () => {
  let ctx: E2EContext;
  const fake = createFakeAiClient();
  beforeAll(async () => {
    ctx = createE2EContext();
    const current = await ctx.database.pool.query('SELECT current_database() AS name');
    if (!String(current.rows[0].name).endsWith('_test')) throw new Error('AIT E2E requires *_test database');
    // Seed 07 đổi search_path của phiên → kết nối riêng rồi huỷ (xem ait-scenario.e2e.test.ts).
    const seeder = await ctx.database.pool.connect();
    try {
      await seeder.query(readFileSync('db/demo/07_seed_quote_features.sql', 'utf8'));
      await seeder.query(readFileSync('db/demo/10_seed_feedback_markets.sql', 'utf8'));
    } finally {
      seeder.release(true);
    }
    setAiClientForTests(fake.client);
    fake.defaultChat('FeedbackOpinionExtraction', (req) => {
      const restaurant = req.user.match(/(R\d+) [^\n]*Demo/iu)?.[1] ?? 'R1';
      const attraction = req.user.match(/(A\d+) Demo Trang An/u)?.[1] ?? 'A1';
      const responses = [
        ...req.user.matchAll(/<<<FEEDBACK id=(\d+) nationality=(\w+)>>>\n([\s\S]*?)\n<<<END_FEEDBACK>>>/g),
      ].map((m) => {
        const quote = m[3]!;
        return {
          feedbackId: Number(m[1]),
          countryCode: m[2],
          language: 'en',
          opinions: [
            {
              aspect: quote.includes('walking') ? 'PACE' : 'FOOD_DIETARY',
              polarity: m[2] === 'IN' ? 'NEG' : 'POS',
              intensity: 3,
              targetRef: quote.includes('walking') ? attraction : restaurant,
              dayRef: quote.includes('walking') ? 'D4' : 'D2',
              quote,
              quoteVi: quote,
              controllable: true,
              confidence: 1,
            },
          ],
        };
      });
      return fake.json({ responses });
    });
    fake.defaultChat('ItineraryPlan', (req) => {
      const input = JSON.parse(req.user.split('\nREPAIR:')[0]!) as {
        TEMPLATE: ItineraryPlan;
        candidates: PlanCandidate[];
      };
      const veggie = input.candidates.find((c) => c.kind === 'DINING' && c.tags.includes('VEGETARIAN_OK'))!;
      const tamCoc = input.candidates.find((c) => c.kind === 'ATTRACTION' && c.name.includes('Tam Coc'))!;
      return fake.json({
        ...input.TEMPLATE,
        days: input.TEMPLATE.days.map((d) => ({
          dayNumber: d.dayNumber,
          title: d.title,
          areaRef: `K${d.area.id}`,
          overnightAreaRef: d.overnightArea ? `K${d.overnightArea.id}` : null,
          items: d.items.map((i) => ({
            ref: i.kind === 'DINING' ? veggie.ref : i.kind === 'ATTRACTION' ? tamCoc.ref : i.ref,
            kind: i.kind,
            meals: i.meals,
            note: i.note,
            source: i.kind === 'DINING' ? 'DIETARY' : 'TEMPLATE',
          })),
          description: d.description,
          why: [],
        })),
      });
    });
  });
  afterAll(async () => {
    setAiClientForTests();
    await ctx?.database.close();
  });

  it('keeps group-level evidence and applies vegetarian replacement in a separate tour', async () => {
    const db = ctx.database.db;
    const actor = (await db.selectFrom('appUser').select('id').orderBy('id').executeTakeFirstOrThrow()).id;
    const env = loadEnv({
      ...process.env,
      AI_ENABLED: 'true',
      AIT_ENABLED: 'true',
      OPENAI_API_KEY: 'test',
      OPENAI_CHAT_MODEL: 'fake',
    });
    const runInTx = createTxRunner(db);
    const core = createAiCore({ db, env });
    const opinions = createOpinionsService({ db, runInTx, core });
    const quotes = await db
      .selectFrom('quotation')
      .select(['id', 'partnerAgentId'])
      .where('quotationNumber', 'like', 'DEMO-AIT-Q%')
      .execute();
    for (const q of quotes) await opinions.extract(q.id);
    const template = await db
      .selectFrom('tour')
      .select('id')
      .where('code', '=', 'DEMO-AIT-A')
      .executeTakeFirstOrThrow();
    const markets = await db
      .selectFrom('marketSegment')
      .select(['id', 'code'])
      .where('code', 'in', ['DEMO-AIT-IN', 'DEMO-AIT-CN'])
      .execute();
    const india = markets.find((m) => m.code === 'DEMO-AIT-IN')!.id;
    const china = markets.find((m) => m.code === 'DEMO-AIT-CN')!.id;
    const preferences = createPreferencesService({ db, runInTx });
    const inFit = await preferences.tourFit(template.id, india);
    const cnFit = await preferences.tourFit(template.id, china);
    expect(inFit.risks.some((r) => r.target.type === 'RESTAURANT')).toBe(true);
    expect(cnFit.normalized).toBeGreaterThan(inFit.normalized);
    const tourRequest = await runInTx(actor, (trx) =>
      trx
        .insertInto('tourRequest')
        .values({
          partnerAgentId: quotes[0]!.partnerAgentId,
          requestCode: `AIT-E2E-${Date.now()}`,
          startDate: '2027-02-10',
          endDate: '2027-02-14',
          nights: 4,
          adultCount: 25,
          marketSegmentId: india,
          requirements: '18 vegetarian guests',
          extraction: JSON.stringify({ dietary: [{ type: 'VEGETARIAN', count: 18 }] }),
        })
        .returning('id')
        .executeTakeFirstOrThrow(),
    );
    const drafts = createDraftsService({ db, runInTx, env, logger: pino({ level: 'silent' }) }, core);
    const draft = await drafts.create(actor, tourRequest.id, {
      mode: 'FROM_TEMPLATE',
      baseTourId: template.id,
      applyFixes: true,
    });
    expect(draft.violations).toEqual([]);
    const applied = await drafts.apply(actor, tourRequest.id, draft.id, { applyPlan: true });
    expect(applied.tourId).not.toBe(template.id);
    expect(applied.tourCode).toMatch(/-BS\d+$/);
    const fitAfter = await preferences.tourFit(applied.tourId, india);
    expect(fitAfter.risks.some((r) => r.target.type === 'RESTAURANT')).toBe(false);
    const original = await preferences.tourFit(template.id, india);
    expect(original.risks.some((r) => r.target.type === 'RESTAURANT')).toBe(true);
  });
});
