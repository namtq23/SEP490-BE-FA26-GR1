import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { setAiClientForTests } from '../../src/modules/ai/ai-client.provider.js';
import { sampleExtraction } from '../helpers/ai-fixtures.js';
import { createFakeAiClient } from '../helpers/fake-ai-client.js';
import { createE2EContext, login, type E2EContext } from './setup.js';

const TEXT =
  '30位台灣旅客 + 2位領隊，1月20–23日，河內–下龍灣–寧平，四星酒店，3位素食，預算每人約180美元，不安排購物';

const AI_ENV = { AI_ENABLED: 'true', OPENAI_API_KEY: 'test-key', OPENAI_CHAT_MODEL: 'fake-chat' };

/** BE-AIR-04: POST /ai/tour-requests/parse với client AI giả (không gọi OpenAI). */
describe('BE-AIR-04: POST /ai/tour-requests/parse', () => {
  let ctx: E2EContext;
  let off: E2EContext;
  let sale: string;
  let staff: string;
  const fake = createFakeAiClient();
  const saved: Record<string, string | undefined> = {};

  beforeAll(async () => {
    for (const k of Object.keys(AI_ENV)) saved[k] = process.env[k];
    process.env.AI_ENABLED = 'false';
    off = createE2EContext();
    Object.assign(process.env, AI_ENV);
    ctx = createE2EContext();
    setAiClientForTests(fake.client);
    sale = await login(ctx.app, 'SALE-01');
    staff = await login(ctx.app, 'QL-LT');
  });

  afterAll(async () => {
    setAiClientForTests();
    for (const [k, v] of Object.entries(saved)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
    await ctx?.database.db
      .deleteFrom('aiCallLog')
      .where('requestRef', '=', 'tour_request:parse')
      .where('model', '=', 'fake-chat')
      .execute();
    await ctx?.database.close();
    await off?.database.close();
  });

  const parse = (body: object, token = sale, app = ctx.app) =>
    request(app).post('/api/v1/ai/tour-requests/parse').set('authorization', `Bearer ${token}`).send(body);

  it('turns the Chinese example into a draft with areas mapped by SQL', async () => {
    fake.queueChat(fake.json(sampleExtraction()));
    const res = await parse({ text: TEXT }).expect(200);
    const areas = await ctx.database.db
      .selectFrom('administrativeArea')
      .select(['id', 'code'])
      .where('code', 'in', ['HA-NOI', 'QUANG-NINH', 'NINH-BINH'])
      .execute();
    const id = (code: string) => areas.find((a) => a.code === code)!.id;
    expect(res.body.draft).toMatchObject({
      startDate: '2027-01-20',
      endDate: '2027-01-23',
      nights: 3,
      adultCount: 30,
      childCount: 0,
      guideCount: 2,
      areaIds: [id('HA-NOI'), id('QUANG-NINH'), id('NINH-BINH')],
      budgetPerPerson: 180,
      budgetCurrency: 'USD',
      requirements: '3 khách ăn chay. Không shopping. Khách sạn 4★.',
    });
    expect(res.body.draft.starTierId).toEqual(expect.any(Number));
    expect(res.body.warnings).toContain('Chưa xác định đối tác: chọn trong danh sách.');
    // Model nhận enum tên tỉnh trong JSON Schema, không nhận id.
    const req = fake.chatCalls.at(-1)!;
    expect(JSON.stringify(req.jsonSchema)).toContain('Quảng Ninh');
    expect(req.user).toContain('河內');
  });

  it('writes nothing but ai_call_log', async () => {
    const count = async () =>
      Number(
        (
          await ctx.database.db
            .selectFrom('tourRequest')
            .select((eb) => eb.fn.countAll<number>().as('n'))
            .executeTakeFirstOrThrow()
        ).n,
      );
    const before = await count();
    fake.queueChat(fake.json(sampleExtraction()));
    await parse({ text: TEXT }).expect(200);
    expect(await count()).toBe(before);
    const logs = await ctx.database.db
      .selectFrom('aiCallLog')
      .select(['status', 'error'])
      .where('requestRef', '=', 'tour_request:parse')
      .where('model', '=', 'fake-chat')
      .execute();
    expect(logs.length).toBeGreaterThanOrEqual(2);
    expect(logs.every((l) => l.status === 'OK')).toBe(true);
  });

  it('returns 422 for too short text, 502 for a schema mismatch, 403 without quotation.manage', async () => {
    await parse({ text: 'ngắn quá' }).expect(422);
    fake.queueChat({ content: '{"language": 1}' });
    fake.queueChat({ content: 'not json' });
    const bad = await parse({ text: TEXT }).expect(502);
    expect(bad.body.message).toBe('Không đọc được yêu cầu, hãy nhập tay');
    await parse({ text: TEXT }, staff).expect(403);
  });

  it('returns 503 when AI is disabled', async () => {
    const res = await parse({ text: TEXT }, sale, off.app).expect(503);
    expect(res.body.message).toBe('Chức năng AI chưa bật');
  });
});
