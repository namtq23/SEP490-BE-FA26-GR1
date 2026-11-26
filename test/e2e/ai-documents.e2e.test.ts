import { readFileSync } from 'node:fs';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { setAiClientForTests } from '../../src/modules/ai/ai-client.provider.js';
import { createFakeAiClient } from '../helpers/fake-ai-client.js';
import { makePdf } from '../helpers/pdf-fixtures.js';
import { createE2EContext, login, type E2EContext } from './setup.js';

const AI_ENV = {
  AI_ENABLED: 'true',
  OPENAI_API_KEY: 'test-key',
  OPENAI_CHAT_MODEL: 'fake-chat',
  OPENAI_VISION_MODEL: 'fake-vision',
};

const LINES = [
  'Doan 30 khach Dai Loan + 2 HDV, 20-23/01, Ha Noi - Ha Long - Ninh Binh, KS 4 sao',
  'Ngay 1: Ha Noi, pho co, Van Mieu. Ngay 2: Ha Long, du thuyen dem tren vinh',
];

/** BE-AIR-10: POST /ai/documents/pdf-to-markdown với client AI giả (không gọi OpenAI). */
describe('BE-AIR-10: PDF → Markdown', () => {
  let ctx: E2EContext;
  let sale: string;
  let staff: string;
  const fake = createFakeAiClient();
  const saved: Record<string, string | undefined> = {};

  beforeAll(async () => {
    for (const k of Object.keys(AI_ENV)) saved[k] = process.env[k];
    Object.assign(process.env, AI_ENV);
    ctx = createE2EContext();
    setAiClientForTests(fake.client);
    fake.defaultChat(
      'PageMarkdown',
      fake.json({ markdown: '# 越南富国岛5天4晚纯玩团\n\n- 连住4晚海边五星酒店' }),
    );
    sale = await login(ctx.app, 'SALE-01');
    staff = await login(ctx.app, 'QL-LT');
  });

  afterAll(async () => {
    setAiClientForTests();
    for (const [k, v] of Object.entries(saved)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
    await ctx?.database.db.deleteFrom('aiCallLog').where('model', '=', 'fake-vision').execute();
    await ctx?.database.close();
  });

  const upload = (pdf: Buffer, token = sale, fileName = 'chuong-trinh.pdf') =>
    request(ctx.app)
      .post('/api/v1/ai/documents/to-markdown')
      .set('authorization', `Bearer ${token}`)
      .send({ fileName, contentBase64: pdf.toString('base64') });

  it('trang chữ lấy thẳng, trang ảnh nhờ model đọc ảnh; gửi lại cùng file thì dùng kết quả đã nhớ', async () => {
    const pdf = makePdf([{ image: { width: 800, height: 1100 } }, { text: LINES }]);
    const calls = fake.chatCalls.length;
    const res = await upload(pdf).expect(200);
    expect(res.body).toMatchObject({
      fileName: 'chuong-trinh.pdf',
      pages: 2,
      textPages: [2],
      ocrPages: [1],
      skippedPages: [],
      cached: false,
    });
    expect(res.body.markdown).toMatch(/^## Trang 1 \(đọc từ ảnh\)\n\n# 越南富国岛/);
    expect(res.body.markdown).toContain('## Trang 2\n\nDoan 30 khach Dai Loan');
    const call = fake.chatCalls.at(-1)!;
    expect(call.model).toBe('fake-vision');
    expect(call.images?.[0]).toMatch(/^data:image\/png;base64,/);

    const again = await upload(pdf).expect(200);
    expect(again.body.cached).toBe(true);
    expect(fake.chatCalls.length).toBe(calls + 1);

    const log = await ctx.database.db
      .selectFrom('aiCallLog')
      .select(['feature', 'status'])
      .where('model', '=', 'fake-vision')
      .execute();
    expect(log).toEqual([{ feature: 'AIR_OCR', status: 'OK' }]);
  });

  it('file Word .doc: lấy chữ và bảng trực tiếp, không gọi AI', async () => {
    const calls = fake.chatCalls.length;
    const doc = readFileSync('test/fixtures/ai/itinerary.doc');
    const res = await upload(doc, sale, 'chuong-trinh.doc').expect(200);
    expect(res.body).toMatchObject({ kind: 'DOC', fileName: 'chuong-trinh.doc', ocrPages: [] });
    expect(res.body.markdown).toContain('VN-587 | 08:40 | 10:25');
    expect(fake.chatCalls.length).toBe(calls);
  });

  it('422 file không phải PDF, 403 không có quyền lập báo giá', async () => {
    const bad = await upload(Buffer.from('hello')).expect(422);
    expect(bad.body.message).toMatch(/Chỉ nhận file PDF hoặc Word/);
    await upload(makePdf([{ text: LINES }]), staff).expect(403);
  });
});
