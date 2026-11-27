import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { setAiClientForTests } from '../../src/modules/ai/ai-client.provider.js';
import type { ChatRequest } from '../../src/modules/ai/ai-client.js';
import { knowledgeRepository } from '../../src/modules/ai/knowledge.repository.js';
import { sha256 } from '../../src/modules/ai/chunker.js';
import { createFakeAiClient, fakeEmbedding } from '../helpers/fake-ai-client.js';
import { createE2EContext, login, uniqueSuffix, type E2EContext } from './setup.js';

const AI_ENV = { AI_ENABLED: 'true', OPENAI_API_KEY: 'test-key', OPENAI_CHAT_MODEL: 'fake-chat-ask' };

/**
 * BE-AQA-04/05: POST /ai/ask trên DB thật với client AI giả.
 * Nhân viên giá bộ phận Lưu trú không bao giờ thấy tài liệu của NCC xe/visa (lọc trước khi tìm), Sale thấy cả hai;
 * câu trích bịa bị hậu kiểm loại → notFound.
 */
describe('BE-AQA-05: /ai/ask lọc nguồn theo quyền + hậu kiểm', () => {
  let ctx: E2EContext;
  const fake = createFakeAiClient();
  const saved: Record<string, string | undefined> = {};
  const tokens: Record<string, string> = {};
  const tag = uniqueSuffix();
  // id nguồn lớn, không trùng dữ liệu thật (knowledge_chunk không có khoá ngoại tới nguồn).
  const base = 910_000_000 + Math.floor(Math.random() * 1_000_000);
  const docs = [
    {
      sourceId: base,
      title: `HĐ LT-${tag} · Khách sạn Biển Xanh`,
      content: `Điều kiện huỷ phòng ${tag}: huỷ trước 14 ngày không mất phí; trẻ em dưới 6 tuổi miễn phí.`,
      serviceCategory: 'ACCOMMODATION',
    },
    {
      sourceId: base + 1,
      title: `HĐ XV-${tag} · Nhà xe Hoàng Long`,
      content: `Điều kiện huỷ xe ${tag}: huỷ trước 3 ngày phạt 30% giá trị chuyến.`,
      serviceCategory: 'TRANSPORT',
    },
  ];
  /** Prompt "NGUỒN" lần gọi trả lời gần nhất — để biết model đã được thấy những tài liệu nào. */
  const lastAnswerPrompt = () =>
    fake.chatCalls.filter((c) => c.schemaName === 'AskAnswer').at(-1)?.user ?? '';
  let answerReply: (req: ChatRequest) => unknown;

  beforeAll(async () => {
    for (const k of Object.keys(AI_ENV)) saved[k] = process.env[k];
    Object.assign(process.env, AI_ENV);
    ctx = createE2EContext();
    setAiClientForTests(fake.client);
    for (const u of ['SALE-01', 'NV-LT']) tokens[u] = await login(ctx.app, u);
    for (const d of docs)
      await knowledgeRepository.upsertChunk(ctx.database.db, {
        sourceType: 'CONTRACT_DOC',
        sourceId: d.sourceId,
        chunkNo: 0,
        title: d.title,
        content: d.content,
        contentHash: sha256(d.content),
        metadata: { supplierId: d.sourceId, serviceCategory: d.serviceCategory, validTo: '2099-12-31' },
        embedding: fakeEmbedding(`${d.title} ${d.content}`),
      });
    fake.defaultChat('AskRewrite', () =>
      fake.json({
        question: `Điều kiện huỷ ${tag} là gì?`,
        intent: 'POLICY',
        supplierNames: [],
        date: null,
        language: 'vi',
      }),
    );
    fake.defaultChat('AskAnswer', (req) => fake.json(answerReply(req)));
  });

  afterAll(async () => {
    setAiClientForTests();
    for (const [k, v] of Object.entries(saved)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
    const db = ctx?.database.db;
    if (db) {
      await db
        .deleteFrom('knowledgeChunk')
        .where('sourceType', '=', 'CONTRACT_DOC')
        .where(
          'sourceId',
          'in',
          docs.map((d) => d.sourceId),
        )
        .execute();
      await db
        .deleteFrom('aiConversation')
        .where('id', 'in', (eb) =>
          eb.selectFrom('aiMessage').select('conversationId').where('question', 'like', `%${tag}%`),
        )
        .execute();
      await db
        .deleteFrom('aiCallLog')
        .where('model', 'in', ['fake-chat-ask', 'text-embedding-3-small'])
        .where('requestRef', 'like', 'ask:%')
        .execute();
    }
    await ctx?.database.close();
  });

  const ask = (token: string, question: string) =>
    request(ctx.app).post('/api/v1/ai/ask').set('authorization', `Bearer ${token}`).send({ question });

  /** Trả lời trích nguồn [1] bằng câu có thật trong nguồn đó. */
  const citeFirst = (req: ChatRequest) => {
    const first = /\[1\][^\n]*\n([^\n]+)/.exec(req.user)?.[1] ?? '';
    return {
      answer: 'Theo hợp đồng [1].',
      citations: [{ n: 1, quote: first.slice(0, 60) }],
      notFound: false,
      confidence: 0.8,
      followUps: [],
    };
  };

  it('nhân viên giá Lưu trú chỉ thấy tài liệu NCC lưu trú; Sale thấy cả tài liệu xe', async () => {
    answerReply = citeFirst;
    const staff = await ask(tokens['NV-LT']!, `Điều kiện huỷ ${tag}?`).expect(200);
    expect(lastAnswerPrompt()).toContain(`HĐ LT-${tag}`);
    expect(lastAnswerPrompt()).not.toContain(`HĐ XV-${tag}`);
    expect(staff.body.citations.map((c: { title: string }) => c.title)).not.toContain(docs[1]!.title);

    await ask(tokens['SALE-01']!, `Điều kiện huỷ ${tag}?`).expect(200);
    expect(lastAnswerPrompt()).toContain(`HĐ LT-${tag}`);
    expect(lastAnswerPrompt()).toContain(`HĐ XV-${tag}`);
  });

  it('câu trích bịa bị loại → notFound, câu hỏi vẫn được lưu vào hội thoại', async () => {
    answerReply = () => ({
      answer: 'Huỷ miễn phí bất cứ lúc nào [1].',
      citations: [{ n: 1, quote: 'free cancellation at any time without penalty' }],
      notFound: false,
      confidence: 0.9,
      followUps: [],
    });
    const res = await ask(tokens['SALE-01']!, `Huỷ ${tag} có mất phí không?`).expect(200);
    expect(res.body).toMatchObject({ notFound: true, citations: [] });
    const msg = await ctx.database.db
      .selectFrom('aiMessage')
      .select(['notFound', 'intent'])
      .where('id', '=', res.body.messageId)
      .executeTakeFirstOrThrow();
    expect(msg).toEqual({ notFound: true, intent: 'POLICY' });
  });

  it('câu trả lời có số tiền không có trong nguồn → warnings unverifiedNumbers', async () => {
    answerReply = (req) => ({ ...citeFirst(req), answer: 'Phí huỷ 9.999.999 ₫ [1].' });
    const res = await ask(tokens['SALE-01']!, `Phí huỷ ${tag}?`).expect(200);
    expect(res.body.notFound).toBe(false);
    expect(res.body.warnings).toContain('unverifiedNumbers');
  });
});
