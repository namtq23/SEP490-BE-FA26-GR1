import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeDb, fakeTxRunner } from '../../../../test/helpers/fakes.js';
import { aiConversationRepository as conversations } from '../ai-conversation.repository.js';
import type { SearchHit } from '../knowledge.service.js';
import { askScopeRepository as scopeRepo } from './ask-scope.repository.js';
import { createAskService } from './ask.service.js';
import type { ToolSource } from './ask-sources.js';

vi.mock('../ai-conversation.repository.js', () => ({
  aiConversationRepository: {
    findOwned: vi.fn(),
    recentMessages: vi.fn(async () => []),
    create: vi.fn(async () => ({ id: 7, scope: {} })),
    insertMessage: vi.fn(async () => ({ id: 41 })),
  },
}));
vi.mock('./ask-scope.repository.js', () => ({
  askScopeRepository: {
    quotation: vi.fn(),
    quotationSupplierIds: vi.fn(),
    quotationItem: vi.fn(),
    suppliers: vi.fn(async (_db: unknown, ids: number[]) =>
      ids.map((id) => ({ id, name: `NCC ${id}`, serviceCategory: 'ACCOMMODATION' })),
    ),
    suppliersByName: vi.fn(async () => []),
    rules: vi.fn(async () => []),
    departmentByCode: vi.fn(async () => ({ code: 'LUU_TRU', name: 'Lưu trú' })),
  },
}));

const hit = (over: Partial<SearchHit> = {}): SearchHit => ({
  id: 812,
  sourceType: 'CONTRACT_DOC',
  sourceId: 14,
  chunkNo: 3,
  title: 'HĐ FUR-2026-01 · Furama Resort',
  content: 'Compulsory Gala Dinner on 24 Dec: VND 2,500,000 net/person; children under 6 free of charge.',
  metadata: { supplierId: 3, page: 4, validTo: '2027-03-31', expired: false },
  score: 0.03,
  cosine: 0.8,
  ...over,
});

const priceTool: ToolSource = {
  sourceType: 'PRICE_REPOSITORY',
  sourceId: 552,
  tool: 'getServicePrices',
  title: 'Kho giá · Furama · Deluxe Garden · 2026-12-24',
  content: 'Giá NET: 3.640.000 VND/phòng/đêm',
  validTo: '2026-12-31',
  open: { kind: 'PRICE', servicePriceId: 552 },
};

function setup(opts: {
  rewrite: Record<string, unknown>;
  answer?: Record<string, unknown>;
  hits?: SearchHit[];
  tools?: ToolSource[];
}) {
  const callModel = vi.fn(async (input: { schemaName: string; user: string }) =>
    input.schemaName === 'AskRewrite'
      ? { supplierNames: [], date: null, language: 'vi', question: 'q', ...opts.rewrite }
      : opts.answer,
  );
  const search = vi.fn(async (_q: { validOn?: string }) => opts.hits ?? []);
  const priceFacts = vi.fn(async () => opts.tools ?? []);
  const tx = fakeTxRunner();
  const service = createAskService({
    db: fakeDb,
    runInTx: tx.runInTx,
    core: { assertEnabled: vi.fn(), callModel: callModel as never },
    knowledge: { search: search as never },
    categoriesOf: async () => null,
    priceFacts,
    today: () => '2026-11-26',
  });
  return { service, callModel, search, priceFacts, tx };
}

const user = { id: 5, canSeeFeedback: false };

beforeEach(() => vi.clearAllMocks());

describe('POST /ai/ask (BE-AQA-04)', () => {
  it('OUT_OF_SCOPE: từ chối, không tìm kiếm, không gọi model sinh câu trả lời; vẫn lưu tin nhắn', async () => {
    const { service, callModel, search } = setup({ rewrite: { intent: 'OUT_OF_SCOPE' } });
    const res = await service.ask(user, { question: 'Mai Hà Nội mưa không?' });
    expect(res.intent).toBe('OUT_OF_SCOPE');
    expect(res.citations).toEqual([]);
    expect(search).not.toHaveBeenCalled();
    expect(callModel).toHaveBeenCalledTimes(1);
    expect(conversations.insertMessage).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ intent: 'OUT_OF_SCOPE', conversationId: 7 }),
    );
    expect(res).toMatchObject({ conversationId: 7, messageId: 41 });
  });

  it('phạm vi báo giá: lọc đoạn theo NCC của báo giá, ngày đi, bỏ nguồn hết hạn', async () => {
    vi.mocked(scopeRepo.quotation).mockResolvedValue({
      id: 31,
      quotationNumber: 'BG-31',
      startDate: '2026-12-24',
      marketSegmentId: 2,
    });
    vi.mocked(scopeRepo.quotationSupplierIds).mockResolvedValue([3, 9]);
    const { service, search } = setup({
      rewrite: { intent: 'POLICY', question: 'Furama có bắt buộc Gala dinner đêm 24/12 không?' },
      hits: [hit()],
      answer: {
        answer: 'Có. Furama bắt buộc Gala dinner đêm 24/12 [1].',
        citations: [{ n: 1, quote: 'Compulsory Gala Dinner on 24 Dec' }],
        notFound: false,
        confidence: 0.86,
        followUps: ['Có phụ thu phòng đêm 24/12 không?', 'a', 'b'],
      },
    });
    const res = await service.ask(user, { question: 'Gala 24/12?', scope: { quotationId: 31 } });
    expect(search).toHaveBeenCalledWith(
      expect.objectContaining({
        sourceTypes: ['CONTRACT_DOC', 'ADDENDUM_DOC', 'PRICE_SHEET_DOC', 'SERVICE_CONDITION'],
        anyMetadata: [{ supplierId: 3 }, { supplierIds: [3] }, { supplierId: 9 }, { supplierIds: [9] }],
        excludeMetadata: { expired: true },
        validOn: '2026-12-24',
      }),
    );
    expect(res.citations).toEqual([
      expect.objectContaining({
        n: 1,
        sourceType: 'CONTRACT_DOC',
        chunkId: 812,
        page: 4,
        open: { kind: 'DOCUMENT', sourceType: 'CONTRACT_DOC', sourceId: 14, page: 4 },
      }),
    ]);
    expect(res.followUps).toHaveLength(2);
    expect(res.warnings).toEqual(['mayBeIncomplete']);
    expect(conversations.create).toHaveBeenCalledWith(expect.anything(), {
      userId: 5,
      scope: { quotationId: 31 },
    });
  });

  it('PRICE_FACT: lấy Kho giá/quy tắc theo NCC + ngày + phân khúc của dòng báo giá, trích nguồn "Kho giá"', async () => {
    vi.mocked(scopeRepo.quotationItem).mockResolvedValue({
      id: 90,
      quotationId: 31,
      startDate: '2026-12-24',
      marketSegmentId: 2,
      supplierId: 3,
    });
    const { service, priceFacts } = setup({
      rewrite: { intent: 'PRICE_FACT' },
      hits: [hit()],
      tools: [priceTool],
      answer: {
        answer: 'Giá phòng đêm này theo Kho giá là 3.640.000 ₫ [2].',
        citations: [
          { n: 2, quote: 'Giá NET: 3.640.000 VND/phòng/đêm' },
          { n: 9, quote: 'nguồn không tồn tại' },
        ],
        notFound: false,
        confidence: 0.9,
        followUps: [],
      },
    });
    const res = await service.ask(user, { question: 'Giá phòng đêm 24/12?', scope: { quotationItemId: 90 } });
    expect(priceFacts).toHaveBeenCalledWith(fakeDb, {
      supplierIds: [3],
      categories: null,
      date: '2026-12-24',
      marketSegmentId: 2,
    });
    expect(res.citations).toEqual([
      expect.objectContaining({
        n: 2,
        sourceType: 'PRICE_REPOSITORY',
        tool: 'getServicePrices',
        chunkId: null,
        open: { kind: 'PRICE', servicePriceId: 552 },
      }),
    ]);
    expect(res.warnings).toEqual([]);
  });

  it('không có nguồn: notFound + gợi ý bộ phận, không gọi model trả lời', async () => {
    const { service, callModel } = setup({ rewrite: { intent: 'POLICY', question: 'Sea Pearl huỷ phòng?' } });
    const res = await service.ask(user, { question: 'Sea Pearl huỷ phòng?', scope: { supplierId: 3 } });
    expect(res.notFound).toBe(true);
    expect(res.answer).toBe(
      'Tài liệu đã lưu của NCC 3 chưa có thông tin này. Hãy hỏi nhân viên giá bộ phận Lưu trú.',
    );
    expect(res.suggestContact).toEqual({ departmentCode: 'LUU_TRU', departmentName: 'Lưu trú' });
    expect(callModel).toHaveBeenCalledTimes(1);
  });

  it('model trả lời không có trích dẫn hợp lệ → notFound', async () => {
    const { service } = setup({
      rewrite: { intent: 'POLICY' },
      hits: [hit()],
      answer: {
        answer: 'Có.',
        citations: [{ n: 5, quote: 'x' }],
        notFound: false,
        confidence: 0.5,
        followUps: [],
      },
    });
    const res = await service.ask(user, { question: 'Gala 24/12?' });
    expect(res).toMatchObject({ notFound: true, citations: [] });
  });

  it('QUALITY: không có quyền xem phản hồi khách → chỉ tìm khảo sát', async () => {
    const { service, search } = setup({ rewrite: { intent: 'QUALITY' } });
    await service.ask(user, { question: 'Đoàn Hàn phàn nàn gì về Hương Sen?' });
    expect(search).toHaveBeenCalledWith(expect.objectContaining({ sourceTypes: ['SURVEY_NOTE'] }));
    await service.ask({ id: 5, canSeeFeedback: true }, { question: 'Đoàn Hàn phàn nàn gì?' });
    expect(search).toHaveBeenLastCalledWith(
      expect.objectContaining({ sourceTypes: ['SURVEY_NOTE', 'FEEDBACK_COMMENT'] }),
    );
  });

  it('không có phạm vi: tìm NCC theo tên model nhận ra trong câu hỏi', async () => {
    vi.mocked(scopeRepo.suppliersByName).mockResolvedValue([
      { id: 3, name: 'Furama Resort', serviceCategory: 'ACCOMMODATION' },
    ]);
    const { service, search } = setup({ rewrite: { intent: 'POLICY', supplierNames: ['Furama'] } });
    await service.ask(user, { question: 'Furama cho trẻ em ở miễn phí không?' });
    expect(scopeRepo.suppliersByName).toHaveBeenCalledWith(fakeDb, ['Furama']);
    expect(search).toHaveBeenCalledWith(
      expect.objectContaining({ anyMetadata: [{ supplierId: 3 }, { supplierIds: [3] }] }),
    );
  });

  it('hỏi tiếp: dùng phạm vi và 3 câu trước của hội thoại; hội thoại của người khác → 404', async () => {
    vi.mocked(conversations.findOwned).mockResolvedValueOnce({
      id: 7,
      userId: 5,
      scope: { supplierId: 3 },
      createdAt: new Date(),
    });
    vi.mocked(conversations.recentMessages).mockResolvedValueOnce([
      { id: 40, question: 'Furama có gala 24/12?', answer: 'Có [1]' },
    ]);
    const { service, callModel } = setup({ rewrite: { intent: 'OUT_OF_SCOPE' } });
    await service.ask(user, { question: 'Còn trẻ em thì sao?', conversationId: 7 });
    expect(vi.mocked(callModel).mock.calls[0]![0]).toMatchObject({
      user: expect.stringContaining('Hỏi: Furama có gala 24/12?'),
    });
    expect(conversations.create).not.toHaveBeenCalled();

    vi.mocked(conversations.findOwned).mockResolvedValueOnce(undefined);
    await expect(service.ask(user, { question: 'abc', conversationId: 99 })).rejects.toMatchObject({
      statusCode: 404,
    });
  });

  it('câu hỏi ngoài 3–1000 ký tự → 422; che email/điện thoại trước khi gửi model', async () => {
    const { service, callModel } = setup({ rewrite: { intent: 'OUT_OF_SCOPE' } });
    await expect(service.ask(user, { question: ' a ' })).rejects.toMatchObject({ statusCode: 422 });
    await service.ask(user, { question: 'Khách anh Nam 0912 345 678, a@b.com hỏi visa' });
    const sent = vi.mocked(callModel).mock.calls[0]![0];
    expect(sent.user).not.toContain('0912 345 678');
    expect(sent.user).not.toContain('a@b.com');
  });

  describe('hậu kiểm (BE-AQA-05)', () => {
    it('câu trích không có trong đoạn → bỏ trích dẫn; hết trích dẫn → notFound', async () => {
      const { service } = setup({
        rewrite: { intent: 'POLICY' },
        hits: [hit()],
        answer: {
          answer: 'Gala không bắt buộc [1].',
          citations: [{ n: 1, quote: 'Gala dinner is optional for all guests' }],
          notFound: false,
          confidence: 0.7,
          followUps: [],
        },
      });
      const res = await service.ask(user, { question: 'Gala 24/12?', scope: { supplierId: 3 } });
      expect(res).toMatchObject({ notFound: true, citations: [] });
    });

    it('số tiền không có trong nguồn → unverifiedNumbers; [n] của trích dẫn bị loại được bỏ khỏi câu trả lời', async () => {
      const { service } = setup({
        rewrite: { intent: 'POLICY' },
        hits: [hit()],
        answer: {
          answer: 'Furama bắt buộc Gala dinner đêm 24/12 [1], giá 3.000.000 ₫/khách [2].',
          citations: [
            { n: 1, quote: 'Compulsory Gala Dinner on 24 Dec' },
            { n: 2, quote: 'không có' },
          ],
          notFound: false,
          confidence: 0.8,
          followUps: [],
        },
      });
      const res = await service.ask(user, { question: 'Gala 24/12?', scope: { supplierId: 3 } });
      expect(res.answer).toBe('Furama bắt buộc Gala dinner đêm 24/12 [1], giá 3.000.000 ₫/khách.');
      expect(res.citations.map((c) => c.n)).toEqual([1]);
      expect(res.warnings).toEqual(['unverifiedNumbers']);
    });

    it('số tiền có trong nguồn (viết khác kiểu) → không cảnh báo', async () => {
      const { service } = setup({
        rewrite: { intent: 'POLICY' },
        hits: [hit()],
        answer: {
          answer: 'Có, 2.500.000 ₫/khách [1].',
          citations: [{ n: 1, quote: 'VND 2,500,000 net/person' }],
          notFound: false,
          confidence: 0.9,
          followUps: [],
        },
      });
      const res = await service.ask(user, { question: 'Gala 24/12?', scope: { supplierId: 3 } });
      expect(res.warnings).toEqual([]);
    });
  });

  it('câu "không tìm thấy" không lặp lại câu hỏi; nhiều NCC thì gọn, không biết NCC/bộ phận thì câu chung', async () => {
    const { notFoundAnswer } = await import('./ask-prompts.js');
    expect(notFoundAnswer(['A', 'B', 'C'], null)).toBe(
      'Tài liệu đã lưu của A, B và NCC khác chưa có thông tin này. Hãy hỏi nhân viên giá của bộ phận phụ trách.',
    );
    expect(notFoundAnswer([], null)).toBe(
      'Tài liệu đã lưu chưa có thông tin này. Hãy hỏi nhân viên giá của bộ phận phụ trách.',
    );
  });

  it('ngày ghi rõ trong câu hỏi thắng ngày của phạm vi (ngày đi); câu không nêu ngày thì dùng ngày phạm vi', async () => {
    vi.mocked(scopeRepo.quotationItem).mockResolvedValue({
      id: 90,
      quotationId: 31,
      startDate: '2027-01-09',
      marketSegmentId: 2,
      supplierId: 3,
    });
    const { service, search, priceFacts } = setup({
      rewrite: { intent: 'PRICE_FACT', date: '2026-12-15' },
    });
    await service.ask(user, { question: 'Giá phòng đêm 15/12/2026?', scope: { quotationItemId: 90 } });
    expect(search).toHaveBeenCalledWith(expect.objectContaining({ validOn: '2026-12-15' }));
    expect(priceFacts).toHaveBeenCalledWith(fakeDb, expect.objectContaining({ date: '2026-12-15' }));

    const noDate = setup({ rewrite: { intent: 'POLICY', date: 'không rõ' } });
    await noDate.service.ask(user, { question: 'Huỷ phòng thế nào?', scope: { quotationItemId: 90 } });
    expect(noDate.search).toHaveBeenCalledWith(expect.objectContaining({ validOn: '2027-01-09' }));
  });

  it('ngày không ghi năm trong báo giá → lấy năm theo ngày đi; lọc ngày không ra thì tìm lại, cảnh báo hiệu lực', async () => {
    vi.mocked(scopeRepo.quotation).mockResolvedValue({
      id: 57,
      quotationNumber: 'BG-57',
      startDate: '2027-04-20',
      marketSegmentId: 2,
    });
    vi.mocked(scopeRepo.quotationSupplierIds).mockResolvedValue([3]);
    const seasonHit = hit({
      sourceType: 'SERVICE_CONDITION',
      content: 'Dịp Giáng sinh: bắt buộc Gala dinner đêm 24/12 giá 2.500.000 VND/người lớn',
      metadata: { supplierId: 3, validFrom: '2027-01-01', validTo: '2027-04-30', expired: false },
    });
    const { service, search, callModel } = setup({
      rewrite: { intent: 'POLICY', date: '2026-12-24' },
      hits: [seasonHit],
      answer: {
        answer: 'Có, bắt buộc Gala dinner đêm 24/12 [1].',
        citations: [{ n: 1, quote: 'bắt buộc Gala dinner đêm 24/12' }],
        notFound: false,
        confidence: 0.8,
        followUps: [],
      },
    });
    search.mockImplementationOnce(async () => []);
    const res = await service.ask(user, {
      question: 'Có phụ thu bắt buộc đêm 24/12 không?',
      scope: { quotationId: 57 },
    });
    expect(search.mock.calls.map(([q]) => q.validOn)).toEqual(['2027-12-24', undefined]);
    const answerCall = callModel.mock.calls.find(([c]) => c.schemaName === 'AskAnswer')![0];
    expect(answerCall.user).toContain('hiệu lực từ 2027-01-01 đến 2027-04-30');
    expect(answerCall.user).toContain('ngoài ngày hỏi');
    expect(res.notFound).toBe(false);
    expect(res.warnings).toEqual(['outsideValidity']);
  });
});
