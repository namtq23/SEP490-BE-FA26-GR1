import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { setAiClientForTests } from '../../src/modules/ai/ai-client.provider.js';
import { aiConversationRepository } from '../../src/modules/ai/ai-conversation.repository.js';
import { createFakeAiClient } from '../helpers/fake-ai-client.js';
import { createE2EContext, login, uniqueSuffix, type E2EContext } from './setup.js';

const AI_ENV = { AI_ENABLED: 'true', OPENAI_API_KEY: 'test-key', OPENAI_CHAT_MODEL: 'fake-chat-conv' };

/** BE-AQA-06: xem hội thoại, chấm 👍/👎 (chỉ người tạo) và mở nguồn có kiểm quyền — DB thật, AI giả. */
describe('BE-AQA-06: hội thoại, đánh giá, mở nguồn', () => {
  let ctx: E2EContext;
  const fake = createFakeAiClient();
  const saved: Record<string, string | undefined> = {};
  const tokens: Record<string, string> = {};
  const tag = uniqueSuffix();
  let conversationId: number;
  let messageId: number;
  let contractId: number;

  beforeAll(async () => {
    for (const k of Object.keys(AI_ENV)) saved[k] = process.env[k];
    Object.assign(process.env, AI_ENV);
    ctx = createE2EContext();
    setAiClientForTests(fake.client);
    for (const u of ['SALE-01', 'SALE-02', 'NV-LT', 'NV-XV']) tokens[u] = await login(ctx.app, u);
    // Câu ngoài nghiệp vụ: không cần tài liệu trong kho, vẫn tạo hội thoại + tin nhắn.
    fake.defaultChat('AskRewrite', () =>
      fake.json({
        question: `thời tiết ${tag}`,
        intent: 'OUT_OF_SCOPE',
        supplierNames: [],
        date: null,
        language: 'vi',
      }),
    );
    const res = await request(ctx.app)
      .post('/api/v1/ai/ask')
      .set('authorization', `Bearer ${tokens['SALE-01']}`)
      .send({ question: `Mai trời mưa không ${tag}?` })
      .expect(200);
    conversationId = res.body.conversationId;
    messageId = res.body.messageId;
    // HĐ lưu trú có file (dữ liệu demo của DB test).
    const contract = await ctx.database.db
      .selectFrom('priceContract as pc')
      .innerJoin('supplier as s', 's.id', 'pc.supplierId')
      .select('pc.id')
      .where('pc.documentUrl', 'is not', null)
      .where('s.serviceCategory', '=', 'ACCOMMODATION')
      .orderBy('pc.id')
      .executeTakeFirstOrThrow();
    contractId = contract.id;
  });

  afterAll(async () => {
    setAiClientForTests();
    for (const [k, v] of Object.entries(saved)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
    if (conversationId)
      await ctx.database.db.deleteFrom('aiConversation').where('id', '=', conversationId).execute();
    await ctx?.database.db.deleteFrom('aiCallLog').where('model', '=', 'fake-chat-conv').execute();
    await ctx?.database.close();
  });

  const call = (user: string, method: 'get' | 'post', path: string) =>
    request(ctx.app)[method](`/api/v1${path}`).set('authorization', `Bearer ${tokens[user]}`);

  it('GET hội thoại: chỉ người tạo; người khác 404', async () => {
    const own = await call('SALE-01', 'get', `/ai/conversations/${conversationId}`).expect(200);
    expect(own.body).toMatchObject({
      id: conversationId,
      messages: [{ id: messageId, intent: 'OUT_OF_SCOPE', rating: null, citations: [] }],
    });
    await call('SALE-02', 'get', `/ai/conversations/${conversationId}`).expect(404);
  });

  it('chấm 👎 kèm góp ý: lưu, hiện khi xem lại, có trong danh sách cho bộ đánh giá; người khác 404', async () => {
    await call('SALE-02', 'post', `/ai/messages/${messageId}/rating`).send({ rating: -1 }).expect(404);
    await call('SALE-01', 'post', `/ai/messages/${messageId}/rating`)
      .send({ rating: -1, comment: `Không trả lời được ${tag}` })
      .expect(204);
    await call('SALE-01', 'post', `/ai/messages/${messageId}/rating`).send({ rating: 2 }).expect(400);
    const again = await call('SALE-01', 'get', `/ai/conversations/${conversationId}`).expect(200);
    expect(again.body.messages[0]).toMatchObject({ rating: -1, ratingComment: `Không trả lời được ${tag}` });
    const rated = await aiConversationRepository.ratedMessages(ctx.database.db, { rating: -1, limit: 50 });
    expect(rated.find((m) => m.id === messageId)).toMatchObject({
      ratingComment: `Không trả lời được ${tag}`,
    });
  });

  it('mở HĐ: kiểm quyền bộ phận trước khi trả URL', async () => {
    const ok = await call('NV-LT', 'get', `/ai/sources/CONTRACT_DOC/${contractId}/open`)
      .query({ page: 2 })
      .expect(200);
    expect(ok.body).toMatchObject({ url: expect.any(String), page: 2 });
    const denied = await call('NV-XV', 'get', `/ai/sources/CONTRACT_DOC/${contractId}/open`).expect(403);
    expect(JSON.stringify(denied.body)).not.toContain(ok.body.url);
    await call('SALE-01', 'get', `/ai/sources/CONTRACT_DOC/${contractId}/open`).expect(200);
    await call('SALE-01', 'get', `/ai/sources/CONTRACT_DOC/999999999/open`).expect(404);
    await call('SALE-01', 'get', `/ai/sources/TOUR_TEMPLATE/1/open`).expect(400);
  });
});
