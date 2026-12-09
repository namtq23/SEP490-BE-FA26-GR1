import { readFileSync } from 'node:fs';
import { pino } from 'pino';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createTxRunner } from '../../src/db/transaction.js';
import { loadEnv } from '../../src/config/env.js';
import { createAiCore } from '../../src/modules/ai/ai-core.js';
import { setAiClientForTests } from '../../src/modules/ai/ai-client.provider.js';
import { createIndexer } from '../../src/modules/ai/indexer.js';
import { knowledgeSources } from '../../src/modules/ai/knowledge-sources.js';
import { createKnowledgeService } from '../../src/modules/ai/knowledge.service.js';
import { createDraftsService, PLAN_PROMPT_V2 } from '../../src/modules/ai/ait/drafts.service.js';
import type { PlanCandidate, PlanRules } from '../../src/modules/ai/ait/planning.types.js';
import { createFakeAiClient } from '../helpers/fake-ai-client.js';
import { createE2EContext, type E2EContext } from './setup.js';

/**
 * BE-AIT-11: TOUR_DAY (mỗi ngày tour mẫu ACTIVE là một đoạn) và COMPOSE qua cùng pipeline, kiểm tra cứng,
 * ước giá và áp dụng thành tour DRAFT mới. Chỉ client AI giả, DB *_test.
 */
describe('AIT COMPOSE from template days', () => {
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
  let templateDays: number;
  let india: number;
  let partner: number;
  let areaIds: number[];
  const db = () => ctx.database.db;
  const runInTx = () => createTxRunner(db());
  const core = () => createAiCore({ db: db(), env });

  beforeAll(async () => {
    ctx = createE2EContext();
    const current = await ctx.database.pool.query('SELECT current_database() AS name');
    if (!String(current.rows[0].name).endsWith('_test')) throw new Error('AIT E2E requires *_test database');
    // Seed đổi search_path của phiên → chạy trên kết nối riêng rồi huỷ, để pool không còn kết nối thiếu
    // schema public (toán tử vector <=> nằm ở public).
    const seeder = await ctx.database.pool.connect();
    try {
      await seeder.query(readFileSync('db/demo/07_seed_quote_features.sql', 'utf8'));
      await seeder.query(readFileSync('db/demo/10_seed_feedback_markets.sql', 'utf8'));
    } finally {
      seeder.release(true);
    }
    setAiClientForTests(fake.client);
    // Model giả: theo khung ngày, mỗi đêm một KS ở khu vực đó, bữa trưa ở nhà hàng chay nếu khu vực có.
    fake.defaultChat('ItineraryPlan', (req) => {
      const input = JSON.parse(req.user.split('\nREPAIR:')[0]!) as {
        rules: PlanRules;
        candidates: PlanCandidate[];
      };
      const pick = (kind: string, areaId: number, tag?: string) =>
        input.candidates.find(
          (c) => c.kind === kind && c.areaId === areaId && (!tag || c.tags.includes(tag)),
        ) ?? input.candidates.find((c) => c.kind === kind && c.areaId === areaId);
      return fake.json({
        title: 'Ghép từ ngày mẫu',
        days: input.rules.expectedAreas.map((d) => {
          const hotel = d.overnightAreaId ? pick('ACCOMMODATION', d.overnightAreaId) : undefined;
          // Chỉ nhà hàng có nhãn chay (DIETARY là kiểm tra cứng); khu vực không có thì bỏ bữa.
          const lunch = input.candidates.find(
            (c) => c.kind === 'DINING' && c.areaId === d.areaId && c.tags.includes('VEGETARIAN_OK'),
          );
          return {
            dayNumber: d.day,
            title: `Ngày ${d.day}`,
            areaRef: `K${d.areaId}`,
            overnightAreaRef: d.overnightAreaId ? `K${d.overnightAreaId}` : null,
            items: [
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
    actor = (await db().selectFrom('appUser').select('id').orderBy('id').executeTakeFirstOrThrow()).id;
    const template = await db()
      .selectFrom('tour')
      .select(['id', 'durationDays'])
      .where('code', '=', 'DEMO-AIT-A')
      .executeTakeFirstOrThrow();
    templateId = template.id;
    templateDays = template.durationDays;
    india = (
      await db()
        .selectFrom('marketSegment')
        .select('id')
        .where('code', '=', 'DEMO-AIT-IN')
        .executeTakeFirstOrThrow()
    ).id;
    partner = (await db().selectFrom('partnerAgent').select('id').orderBy('id').executeTakeFirstOrThrow()).id;
    const areas = await db()
      .selectFrom('administrativeArea')
      .select(['id', 'code'])
      .where('code', 'in', ['HA-NOI', 'QUANG-NINH', 'NINH-BINH'])
      .execute();
    areaIds = ['HA-NOI', 'QUANG-NINH', 'NINH-BINH'].map((c) => areas.find((a) => a.code === c)!.id);
  });
  afterAll(async () => {
    setAiClientForTests();
    await ctx?.database.close();
  });

  it('indexes each day of an ACTIVE template as a TOUR_DAY chunk with day metadata', async () => {
    const indexer = createIndexer({ db: db(), core: core(), sources: knowledgeSources });
    await indexer.indexSource({ sourceType: 'TOUR_DAY', sourceId: templateId, action: 'UPSERT' });
    const chunks = await db()
      .selectFrom('knowledgeChunk')
      .select(['metadata', 'content'])
      .where('sourceType', '=', 'TOUR_DAY')
      .where('sourceId', '=', templateId)
      .orderBy('chunkNo')
      .execute();
    const metas = chunks.map((c) => c.metadata as Record<string, unknown>);
    expect(new Set(metas.map((m) => m.dayNumber)).size).toBe(templateDays);
    for (const m of metas) {
      expect(m).toMatchObject({ kind: 'TOUR_DAY', tourId: templateId });
      expect(m).toHaveProperty('areaIds');
      expect(m).toHaveProperty('attractionIds');
      expect(m).toHaveProperty('restaurantIds');
      expect(m).toHaveProperty('hotelId');
      expect(m).toHaveProperty('overnightAreaId');
      expect(m).toHaveProperty('driveHours');
    }
    expect(metas.find((m) => m.dayNumber === templateDays)!.overnightAreaId).toBeNull();
  });

  it('builds a COMPOSE draft in request area order, passes hard checks and applies as a new DRAFT tour', async () => {
    const requestId = await runInTx()(actor, async (trx) => {
      const r = await trx
        .insertInto('tourRequest')
        .values({
          partnerAgentId: partner,
          requestCode: `AIT-C-${Date.now()}`,
          startDate: '2027-02-10',
          endDate: '2027-02-14',
          nights: 4,
          adultCount: 25,
          marketSegmentId: india,
          requirements: '25 guests, Ha Noi - Ha Long - Ninh Binh, vegetarian',
          extraction: JSON.stringify({ dietary: [{ type: 'VEGETARIAN', count: 18 }] }),
        })
        .returning('id')
        .executeTakeFirstOrThrow();
      // Thứ tự Sale nhập = thứ tự id (tourRequestsRepository.replaceAreas).
      for (const administrativeAreaId of areaIds)
        await trx
          .insertInto('tourRequestArea')
          .values({ tourRequestId: r.id, administrativeAreaId })
          .execute();
      return r.id;
    });
    const warnings: string[] = [];
    const drafts = createDraftsService(
      {
        db: db(),
        runInTx: runInTx(),
        env,
        logger: pino({ level: 'warn' }, { write: (m: string) => warnings.push(m) }),
      },
      core(),
      createKnowledgeService({ db: db(), core: core() }),
    );
    const before = fake.chatCalls.length;
    const draft = await drafts.create(actor, requestId, { mode: 'COMPOSE', applyFixes: true } as never);

    expect(warnings.join(' ').slice(0, 1500)).toBe('');
    const call = fake.chatCalls.slice(before).find((c) => c.schemaName === 'ItineraryPlan')!;
    expect(call.system).toBe(PLAN_PROMPT_V2);
    const sent = JSON.parse(call.user) as {
      TEMPLATE: unknown;
      TEMPLATE_DAYS: { areaRef: string; days: number[]; examples: { tourId: number }[] }[];
      rules: PlanRules;
    };
    expect(sent.TEMPLATE).toBeNull();
    // Khung: 5 ngày, đủ 3 khu vực, giữ thứ tự yêu cầu.
    const frame = sent.rules.expectedAreas.map((d) => d.areaId);
    expect(frame).toHaveLength(5);
    expect(new Set(frame)).toEqual(new Set(areaIds));
    expect(frame.map((a) => areaIds.indexOf(a))).toEqual([...frame.map((a) => areaIds.indexOf(a))].sort());
    expect(sent.TEMPLATE_DAYS.map((s) => s.areaRef)).toEqual(areaIds.map((a) => `K${a}`));
    expect(sent.TEMPLATE_DAYS.flatMap((s) => s.examples).some((e) => e.tourId === templateId)).toBe(true);

    expect(draft.mode).toBe('COMPOSE');
    expect(JSON.stringify(draft.violations)).toBe('[]');
    expect(draft.estimate.pricePerPerson).not.toBeNull();

    const applied = await drafts.apply(actor, requestId, draft.id, { applyPlan: true });
    const tour = await db()
      .selectFrom('tour')
      .select(['status', 'tourRequestId', 'durationDays'])
      .where('id', '=', applied.tourId)
      .executeTakeFirstOrThrow();
    expect(tour).toMatchObject({ status: 'DRAFT', tourRequestId: requestId, durationDays: 5 });
    const days = await db()
      .selectFrom('tourDay')
      .select(['dayNumber', 'administrativeAreaId'])
      .where('tourId', '=', applied.tourId)
      .orderBy('dayNumber')
      .execute();
    expect(days.map((d) => d.administrativeAreaId)).toEqual(frame);
  });
});
