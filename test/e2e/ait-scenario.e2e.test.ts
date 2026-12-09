import { readFileSync } from 'node:fs';
import { pino } from 'pino';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createTxRunner } from '../../src/db/transaction.js';
import { loadEnv } from '../../src/config/env.js';
import { createAiCore } from '../../src/modules/ai/ai-core.js';
import { setAiClientForTests } from '../../src/modules/ai/ai-client.provider.js';
import { createAitWorker } from '../../src/modules/ai/ait/ait-worker.js';
import { createOpinionsService } from '../../src/modules/ai/ait/opinions.service.js';
import { createPreferencesService } from '../../src/modules/ai/ait/preferences.service.js';
import { createDraftsService } from '../../src/modules/ai/ait/drafts.service.js';
import { createSuggestionsService } from '../../src/modules/ai/suggestions/suggestions.service.js';
import { tourTemplateSource } from '../../src/modules/ai/trips/trip-sources.js';
import { createTourPriceEstimateService } from '../../src/modules/tours/tour-price-estimate.service.js';
import { tourPriceEstimateRepository } from '../../src/modules/tours/tour-price-estimate.repository.js';
import { createTourQuotationService } from '../../src/modules/tours/tour-quotation.service.js';
import type { ItineraryPlan, PlanCandidate } from '../../src/modules/ai/ait/planning.types.js';
import { createFakeAiClient } from '../helpers/fake-ai-client.js';
import { createE2EContext, type E2EContext } from './setup.js';
import { runAitEvaluation } from '../ai-eval/ait/run.js';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

/**
 * Spec BE-AIT §17 — the five E2E steps on the §2 scenario (4 CN groups, 3 IN groups, seafood R7,
 * confirmed vegetarian restaurant, Trang An / Tam Coc). Dedicated *_test database, fake AI client only.
 */
describe('AIT §17 scenario: India vs China on template A', () => {
  let ctx: E2EContext;
  const fake = createFakeAiClient();
  const env = loadEnv({
    ...process.env,
    AI_ENABLED: 'true',
    AIT_ENABLED: 'true',
    OPENAI_API_KEY: 'test',
    OPENAI_CHAT_MODEL: 'fake',
  });
  let actor: number;
  let templateId: number;
  let templateCode: string;
  let india: number;
  let china: number;
  let vegetarianRestaurant: number;
  let seafoodRestaurant: number;
  let partner: number;
  const db = () => ctx.database.db;
  const runInTx = () => createTxRunner(db());
  const core = () => createAiCore({ db: db(), env });

  beforeAll(async () => {
    ctx = createE2EContext();
    const current = await ctx.database.pool.query('SELECT current_database() AS name');
    if (!String(current.rows[0].name).endsWith('_test')) throw new Error('AIT E2E requires *_test database');
    // Seed 07 đổi search_path của phiên → chạy trên kết nối riêng rồi huỷ, để pool không còn kết nối
    // thiếu schema public (toán tử vector <=> nằm ở public).
    const seeder = await ctx.database.pool.connect();
    try {
      await seeder.query(readFileSync('db/demo/07_seed_quote_features.sql', 'utf8'));
      await seeder.query(readFileSync('db/demo/10_seed_feedback_markets.sql', 'utf8'));
    } finally {
      seeder.release(true);
    }
    setAiClientForTests(fake.client);
    fake.defaultChat('FeedbackOpinionExtraction', (req) => {
      const restaurant = req.user.match(/(R\d+) [^\n]*seafood/iu)?.[1] ?? req.user.match(/(R\d+) /u)?.[1];
      const attraction = req.user.match(/(A\d+) Demo Trang An/u)?.[1] ?? null;
      const responses = [
        ...req.user.matchAll(/<<<FEEDBACK id=(\d+) nationality=(\w+)>>>\n([\s\S]*?)\n<<<END_FEEDBACK>>>/g),
      ].map((m) => {
        const quote = m[3]!;
        const walking = quote.includes('walking');
        return {
          feedbackId: Number(m[1]),
          countryCode: /^[A-Z]{2}$/.test(m[2]!) ? m[2] : null,
          language: 'en',
          opinions: [
            {
              aspect: walking ? 'PACE' : 'FOOD_DIETARY',
              polarity: m[2] === 'IN' ? 'NEG' : 'POS',
              intensity: 3,
              targetRef: walking ? attraction : (restaurant ?? null),
              dayRef: walking ? 'D4' : 'D2',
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
            source: i.kind === 'DINING' ? 'DIETARY' : i.kind === 'ATTRACTION' ? 'MARKET_RISK' : 'TEMPLATE',
          })),
          description: d.description,
          why: [],
        })),
      });
    });
    // Reason writer cites exactly the feedback IDs present in the market evidence it was given.
    fake.defaultChat('TourSuggestionReasons', (req) => {
      const candidates = [...req.user.matchAll(/### tourId (\d+)[\s\S]*?(?=### tourId|$)/g)].map((m) => {
        const cited = /"citations":\[([\d,]*)\]/.exec(m[0])?.[1];
        const citations = cited ? cited.split(',').filter(Boolean).map(Number) : [];
        return {
          tourId: Number(m[1]),
          reason: 'Khớp tuyến',
          differences: [],
          marketNote: citations.length ? 'Có phản hồi của các đoàn cùng thị trường.' : null,
          citations,
        };
      });
      return fake.json({ candidates });
    });

    actor = (await db().selectFrom('appUser').select('id').orderBy('id').executeTakeFirstOrThrow()).id;
    const template = await db()
      .selectFrom('tour')
      .select(['id', 'code'])
      .where('code', '=', 'DEMO-AIT-A')
      .executeTakeFirstOrThrow();
    templateId = template.id;
    templateCode = template.code;
    const markets = await db()
      .selectFrom('marketSegment')
      .select(['id', 'code'])
      .where('code', 'in', ['DEMO-AIT-IN', 'DEMO-AIT-CN'])
      .execute();
    india = markets.find((m) => m.code === 'DEMO-AIT-IN')!.id;
    china = markets.find((m) => m.code === 'DEMO-AIT-CN')!.id;
    vegetarianRestaurant = (
      await db()
        .selectFrom('restaurant as r')
        .innerJoin('supplier as s', 's.id', 'r.supplierId')
        .select('r.id')
        .where('s.code', '=', 'DEMO-AIT-VEG')
        .executeTakeFirstOrThrow()
    ).id;
    seafoodRestaurant = (
      await db()
        .selectFrom('restaurant as r')
        .innerJoin('supplier as s', 's.id', 'r.supplierId')
        .select('r.id')
        .where('s.code', '=', 'DEMO-QF-NH-QN1')
        .executeTakeFirstOrThrow()
    ).id;
    partner = (await db().selectFrom('partnerAgent').select('id').orderBy('id').executeTakeFirstOrThrow()).id;
  });
  afterAll(async () => {
    setAiClientForTests();
    await ctx?.database.close();
  });

  async function request(market: number, suffix: string) {
    return runInTx()(actor, async (trx) => {
      const r = await trx
        .insertInto('tourRequest')
        .values({
          partnerAgentId: partner,
          requestCode: `AIT-S-${suffix}-${Date.now()}`,
          startDate: '2027-02-10',
          endDate: '2027-02-14',
          nights: 4,
          adultCount: 25,
          marketSegmentId: market,
          requirements: '25 guests, Ha Noi - Ha Long - Ninh Binh, 18 vegetarian',
          extraction: JSON.stringify({ dietary: [{ type: 'VEGETARIAN', count: 18 }] }),
        })
        .returning('id')
        .executeTakeFirstOrThrow();
      const areas = await trx
        .selectFrom('administrativeArea')
        .select('id')
        .where('code', 'in', ['HA-NOI', 'QUANG-NINH', 'NINH-BINH'])
        .execute();
      await trx
        .insertInto('tourRequestArea')
        .values(areas.map((a) => ({ tourRequestId: r.id, administrativeAreaId: a.id })))
        .execute();
      return r.id;
    });
  }
  const suggestions = () =>
    createSuggestionsService({
      db: db(),
      runInTx: runInTx(),
      core: core(),
      // Semantic retrieval is out of scope here: the template is a perfect semantic hit.
      knowledge: {
        search: async () => [{ sourceType: 'TOUR_TEMPLATE', sourceId: templateId, cosine: 0.9 }] as never,
      },
      estimator: createTourPriceEstimateService({ db: db() }),
      templateSource: tourTemplateSource,
      marketPreferences: createPreferencesService({ db: db(), runInTx: runInTx() }),
    });

  it('1. queued feedback is extracted by the worker into opinions and a negative IN stat for R7', async () => {
    const quotes = await db()
      .selectFrom('quotation')
      .select('id')
      .where('quotationNumber', 'like', 'DEMO-AIT-Q%')
      .execute();
    expect(quotes).toHaveLength(7);
    await createOpinionsService({ db: db(), runInTx: runInTx(), core: core() }).reextract(actor, {
      quotationIds: quotes.map((q) => q.id),
    });
    const worker = createAitWorker({ db: db(), core: core() });
    for (let i = 0; i < 5; i++) if (!(await worker.runBatch()).claimed) break;
    const opinions = await db()
      .selectFrom('feedbackOpinion')
      .select(['origin', 'targetType', 'targetId', 'rootTourId', 'marketSegmentId'])
      .where(
        'quotationId',
        'in',
        quotes.map((q) => q.id),
      )
      .execute();
    expect(opinions.some((o) => o.origin === 'TEXT')).toBe(true);
    expect(opinions.some((o) => o.origin === 'RATING')).toBe(true);
    expect(opinions.every((o) => o.rootTourId === templateId)).toBe(true);
    const stat = await db()
      .selectFrom('marketPreferenceStat')
      .selectAll()
      .where('marketSegmentId', '=', india)
      .where('targetType', '=', 'RESTAURANT')
      .where('targetId', '=', seafoodRestaurant)
      .where('aspect', '=', 'FOOD_DIETARY')
      .executeTakeFirstOrThrow();
    expect(Number(stat.score)).toBeLessThan(0);
    expect(stat.groupCount).toBe(3);
    expect(stat.confidence).toBe('STRONG');
  });

  it('2. an IN request ranks template A with risks and a SWAP_RESOURCE fix to the vegetarian restaurant', async () => {
    const id = await request(india, 'IN');
    const res = await suggestions().suggest(actor, id, { limit: 3, refresh: true });
    const a = res.candidates.find((c: { tourId: number }) => c.tourId === templateId) as unknown as Record<
      string,
      unknown
    >;
    expect(a).toBeDefined();
    const risks = a.risks as unknown as {
      target: { type: string; id: number };
      aspect: string;
      quotes: unknown[];
    }[];
    expect(risks.some((r) => r.target.type === 'RESTAURANT' && r.target.id === seafoodRestaurant)).toBe(true);
    const fixes = a.fixes as unknown as {
      op: string;
      from: { id: number };
      to: { id: number; tags: string[] };
    }[];
    expect(fixes.length).toBeGreaterThan(0);
    const restaurantFix = fixes.find(
      (f) =>
        f.from.id === seafoodRestaurant &&
        f.op === 'SWAP_RESOURCE' &&
        (f as { from: { type?: string } }).from.type === 'RESTAURANT',
    )!;
    expect(restaurantFix).toMatchObject({
      op: 'SWAP_RESOURCE',
      from: { id: seafoodRestaurant },
      to: { id: vegetarianRestaurant },
    });
    expect(restaurantFix.to.tags).toContain('VEGETARIAN_OK');
    expect(a.scoreIfFixed as number).toBeGreaterThan(a.score as number);
    expect((a.scoreParts as unknown as { feedback: number }).feedback).toBeLessThan(0.5);
    // Citations are limited to the evidence BE sent; the note survives only then.
    expect(a.marketNote).toBeTruthy();
    expect((a.marketFit as { marketSegment?: { id: number } }).marketSegment?.id).toBe(india);
    // Reopening returns the stored market data without recomputing.
    const saved = await suggestions().saved(id);
    const again = saved.candidates.find(
      (c: { tourId: number }) => c.tourId === templateId,
    ) as unknown as Record<string, unknown>;
    expect(again.fixes).toEqual(a.fixes);
  });

  it('3. a CN request gives template A a higher feedback score than the IN request', async () => {
    const inId = await request(india, 'IN2');
    const cnId = await request(china, 'CN');
    const part = async (id: number) => {
      const res = await suggestions().suggest(actor, id, { limit: 3, refresh: true });
      const a = res.candidates.find((c: { tourId: number }) => c.tourId === templateId) as {
        scoreParts: { feedback: number };
      };
      return a.scoreParts.feedback;
    };
    const cn = await part(cnId);
    expect(cn).toBeGreaterThan(0.5);
    expect(cn).toBeGreaterThan(await part(inId));
  });

  it('4–5. FROM_TEMPLATE draft → apply → BS copy with vegetarian day 2; copy lineage; draft price = real quote', async () => {
    const requestId = await request(india, 'DRAFT');
    const drafts = createDraftsService(
      { db: db(), runInTx: runInTx(), env, logger: pino({ level: 'silent' }) },
      core(),
    );
    const draft = await drafts.create(actor, requestId, {
      mode: 'FROM_TEMPLATE',
      baseTourId: templateId,
      applyFixes: true,
    });
    expect(draft.violations).toEqual([]);
    expect(draft.ops.length).toBeGreaterThan(0);
    expect(draft.ops.every((o) => o.opId && o.source && o.preselected !== undefined)).toBe(true);
    // Người dựng nháp không phải sale phụ trách mã khách vẫn có giá ước tính (ước giá không tạo báo giá thật).
    expect(draft.estimate.error).toBeNull();
    expect(draft.estimate.pricePerPerson).not.toBeNull();
    const applied = await drafts.apply(actor, requestId, draft.id, { opIds: draft.ops.map((o) => o.opId) });
    expect(applied.tourCode).toMatch(new RegExp(`^${templateCode}-BS\\d+$`));
    const day2 = await db()
      .selectFrom('tourDay as d')
      .innerJoin('tourItem as i', 'i.tourDayId', 'd.id')
      .innerJoin('menuPackage as m', 'm.id', 'i.menuPackageId')
      .select('m.restaurantId')
      .where('d.tourId', '=', applied.tourId)
      .where('d.dayNumber', '=', 2)
      .execute();
    expect(day2.map((r) => r.restaurantId)).toEqual([vegetarianRestaurant]);
    // Untouched days are kept exactly as duplicated (quantity/unit preserved).
    const day1 = await db()
      .selectFrom('tourDay as d')
      .innerJoin('tourItem as i', 'i.tourDayId', 'd.id')
      .select(['i.quantity', 'i.unit'])
      .where('d.tourId', '=', applied.tourId)
      .where('d.dayNumber', '=', 1)
      .executeTakeFirstOrThrow();
    expect(day1).toMatchObject({ unit: 'ROOM' });
    await expect(drafts.apply(actor, requestId, draft.id, { applyPlan: true })).rejects.toMatchObject({
      statusCode: 422,
    });

    // 5. Real quotation from the applied tour with the same request data → same price per person.
    const estimator = createTourPriceEstimateService({ db: db() });
    const segment = await tourPriceEstimateRepository.segment(db(), india);
    const rate = await tourPriceEstimateRepository.latestUsdRate(db());
    const body = await estimator.quoteInput(
      {
        tourId: applied.tourId,
        partnerAgentId: partner,
        marketSegmentId: india,
        startDate: '2027-02-10',
        adultCount: 25,
        childCount: 0,
      },
      Number(segment!.markupMin ?? 0),
      rate!,
    );
    // Chỉ so giá: bỏ kiểm tra sale phụ trách (actor là admin, mã khách có thể do sale khác phụ trách sau seed 06).
    const noOwnerCheck = async () => {};
    const quote = await createTourQuotationService(db(), runInTx(), noOwnerCheck).create(
      actor,
      applied.tourId,
      body,
    );
    expect(Number(quote.pricePerPerson)).toBeCloseTo(draft.estimate.pricePerPerson!, 2);

    // 4 (cont.). Feedback of a trip run from the BS copy rolls up to template A.
    const program = await db()
      .selectFrom('quotation as q')
      .innerJoin('tour as t', 't.id', 'q.tourId')
      .select(['q.id', 't.code'])
      .where('q.id', '=', quote.id)
      .executeTakeFirstOrThrow();
    expect(program.code).toMatch(new RegExp(`^QG-${applied.tourId}-`));
    await runInTx()(actor, async (trx) => {
      const g = await trx
        .insertInto('travelGroup')
        .values({
          name: 'AIT copy trip',
          tourId: quote.tourId,
          quotationId: quote.id,
          partnerAgentId: partner,
          sellerId: actor,
          startDate: '2027-02-10',
          endDate: '2027-02-14',
          status: 'DONE',
          isDemo: true,
        })
        .returning('id')
        .executeTakeFirstOrThrow();
      await trx
        .insertInto('quotationFeedback')
        .values({
          quotationId: quote.id,
          groupId: g.id,
          source: 'GOOGLE_FORM',
          nationality: 'India',
          bestComment: 'The vegetarian restaurant on day 2 was great.',
          responseHash: 'f'.repeat(64),
          importedBy: actor,
        })
        .execute();
    });
    await createOpinionsService({ db: db(), runInTx: runInTx(), core: core() }).extract(quote.id);
    const lineage = await db()
      .selectFrom('feedbackOpinion')
      .select(['templateTourId', 'rootTourId', 'marketSegmentId'])
      .where('quotationId', '=', quote.id)
      .execute();
    expect(lineage.length).toBeGreaterThan(0);
    expect(lineage.every((o) => o.templateTourId === applied.tourId && o.rootTourId === templateId)).toBe(
      true,
    );
    expect(lineage.every((o) => o.marketSegmentId === india)).toBe(true);
  });

  it('6. BE-AIT-10 eval runner scores plans and ranking from DB cases (fake model, rolled back)', async () => {
    const copy = await db()
      .selectFrom('tour')
      .select('id')
      .where('code', 'like', `${templateCode}-BS%`)
      .orderBy('id', 'desc')
      .executeTakeFirstOrThrow();
    const planRequest = await request(india, 'EVAL-P');
    const rankRequest = await request(india, 'EVAL-R');
    const dir = mkdtempSync(join(tmpdir(), 'ait-eval-'));
    const write = (name: string, value: unknown) => {
      writeFileSync(join(dir, name), JSON.stringify(value));
      return join(dir, name);
    };
    const plans = write('plans.json', [
      {
        id: 'p1',
        synthetic: true,
        tourRequestId: planRequest,
        mode: 'FROM_TEMPLATE',
        baseTourId: templateId,
        referenceTourId: copy.id,
      },
    ]);
    const ranking = write('ranking.json', [
      { id: 'r1', synthetic: true, tourRequestId: rankRequest, chosenTourId: templateId },
    ]);
    const draftsBefore = await db()
      .selectFrom('itineraryDraft')
      .select((e) => e.fn.countAll().as('n'))
      .executeTakeFirstOrThrow();
    const knowledge = {
      search: async () => [{ sourceType: 'TOUR_TEMPLATE', sourceId: templateId, cosine: 0.9 }] as never,
    };
    const run = async (set: string, file: string) => {
      const out = join(dir, `${set}-report.json`);
      await runAitEvaluation(db(), [`--set=${set}`, `--file=${file}`, `--out=${out}`, '--no-fail'], {
        core: core(),
        knowledge,
        env,
      });
      return JSON.parse(readFileSync(out, 'utf8'));
    };
    const planReport = (await run('plans', plans)).plans;
    expect(planReport.rows[0]).toMatchObject({ id: 'p1', hardErrors: 0, passedHardChecks: true });
    expect(planReport.rows[0].retention).toBeGreaterThan(0.7);
    expect(planReport.summary).toMatchObject({ cases: 1, errors: 0, corpusReady: false });
    const rankReport = (await run('ranking', ranking)).ranking;
    expect(rankReport.rows[0]).toMatchObject({ id: 'r1', rank: 1, top3: true, fitConfidence: 'STRONG' });
    expect(rankReport.summary).toMatchObject({ top3Rate: 1, corpusReady: false });
    // Drafts created while evaluating are rolled back.
    const draftsAfter = await db()
      .selectFrom('itineraryDraft')
      .select((e) => e.fn.countAll().as('n'))
      .executeTakeFirstOrThrow();
    expect(Number(draftsAfter.n)).toBe(Number(draftsBefore.n));
  });
});
