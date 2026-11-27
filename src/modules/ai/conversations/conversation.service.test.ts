import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeDb, fakeTxRunner } from '../../../../test/helpers/fakes.js';
import { aiConversationRepository as repo } from '../ai-conversation.repository.js';
import { createConversationService } from './conversation.service.js';
import { createSourceOpenService, mimeOf } from './source-open.service.js';
import { fileDocRepository as files } from '../sources/file-doc.repository.js';
import { noteDocRepository as notes } from '../sources/note-doc.repository.js';

vi.mock('../ai-conversation.repository.js', () => ({
  aiConversationRepository: {
    findOwned: vi.fn(),
    messages: vi.fn(),
    findOwnedMessage: vi.fn(),
    setRating: vi.fn(async () => {}),
  },
}));
vi.mock('../sources/file-doc.repository.js', () => ({
  fileDocRepository: { contract: vi.fn(), addendum: vi.fn(), priceSheet: vi.fn() },
}));
vi.mock('../sources/note-doc.repository.js', () => ({
  noteDocRepository: { servicePrice: vi.fn(), survey: vi.fn(), feedback: vi.fn(), visa: vi.fn() },
}));

beforeEach(() => vi.clearAllMocks());

describe('hội thoại (BE-AQA-06)', () => {
  const tx = fakeTxRunner();
  const service = createConversationService({ db: fakeDb, runInTx: tx.runInTx });

  it('người tạo xem được hội thoại kèm tin nhắn; người khác → 404', async () => {
    vi.mocked(repo.findOwned).mockResolvedValueOnce({
      id: 7,
      userId: 5,
      scope: { supplierId: 3 },
      createdAt: new Date('2026-11-26T03:00:00Z'),
    });
    vi.mocked(repo.messages).mockResolvedValueOnce([
      {
        id: 41,
        question: 'Gala 24/12?',
        intent: 'POLICY',
        answer: 'Có [1].',
        notFound: false,
        citations: [{ n: 1 }],
        confidence: '0.860' as never,
        rating: -1,
        ratingComment: 'Sai trang',
        createdAt: new Date('2026-11-26T03:00:01Z'),
      },
    ]);
    const res = await service.get(5, 7);
    expect(repo.findOwned).toHaveBeenCalledWith(fakeDb, 7, 5);
    expect(res).toMatchObject({
      id: 7,
      scope: { supplierId: 3 },
      messages: [{ id: 41, confidence: 0.86, rating: -1, ratingComment: 'Sai trang', citations: [{ n: 1 }] }],
    });

    vi.mocked(repo.findOwned).mockResolvedValueOnce(undefined);
    await expect(service.get(6, 7)).rejects.toMatchObject({ statusCode: 404 });
  });

  it('chấm 👍/👎 trong transaction của người hỏi; góp ý rỗng → null; câu của người khác → 404', async () => {
    vi.mocked(repo.findOwnedMessage).mockResolvedValueOnce({ id: 41, conversationId: 7 });
    await service.rate(5, 41, { rating: -1, comment: '  ' });
    expect(repo.setRating).toHaveBeenCalledWith(expect.anything(), 41, -1, null);
    expect(tx.actors).toContain(5);

    vi.mocked(repo.findOwnedMessage).mockResolvedValueOnce(undefined);
    await expect(service.rate(6, 41, { rating: 1 })).rejects.toMatchObject({ statusCode: 404 });
    expect(repo.setRating).toHaveBeenCalledTimes(1);
  });
});

describe('mở nguồn (BE-AQA-06)', () => {
  const hotelOnly = async () => ['ACCOMMODATION'];
  const service = createSourceOpenService({ db: fakeDb, categoriesOf: hotelOnly });
  const asker = { id: 5, canSeeFeedback: false };
  const contract = {
    id: 14,
    contractNumber: 'FUR-2026-01',
    validFrom: '2026-01-01',
    validTo: '2027-03-31',
    documentUrl: 'https://res.cloudinary.com/bbk/raw/upload/hd.pdf',
    supplierId: 3,
    supplierName: 'Furama',
    serviceCategory: 'ACCOMMODATION',
  };

  it('HĐ thuộc loại dịch vụ được xem → URL file + trang + mime', async () => {
    vi.mocked(files.contract).mockResolvedValueOnce(contract);
    await expect(service.open(asker, 'CONTRACT_DOC', 14, 4)).resolves.toEqual({
      url: contract.documentUrl,
      path: '/suppliers/3',
      page: 4,
      mime: 'application/pdf',
    });
  });

  it('kiểm quyền TRƯỚC khi trả URL: NCC loại khác → 403; HĐ không còn file → 404', async () => {
    vi.mocked(files.contract).mockResolvedValueOnce({ ...contract, serviceCategory: 'TRANSPORT' });
    await expect(service.open(asker, 'CONTRACT_DOC', 14, null)).rejects.toMatchObject({ statusCode: 403 });
    vi.mocked(files.contract).mockResolvedValueOnce({ ...contract, documentUrl: null });
    await expect(service.open(asker, 'CONTRACT_DOC', 14, null)).rejects.toMatchObject({ statusCode: 404 });
    vi.mocked(files.contract).mockResolvedValueOnce(undefined);
    await expect(service.open(asker, 'CONTRACT_DOC', 99, null)).rejects.toMatchObject({ statusCode: 404 });
  });

  it('nguồn trong app trả đường dẫn màn hình; phản hồi khách cần quyền xem báo giá', async () => {
    vi.mocked(notes.survey).mockResolvedValueOnce({
      id: 8,
      status: 'reviewed',
      surveyDate: new Date(),
      generalNote: null,
      reviewComment: null,
      supplierId: 3,
      supplierName: 'Furama',
      serviceCategory: 'ACCOMMODATION',
    });
    await expect(service.open(asker, 'SURVEY_NOTE', 8, null)).resolves.toEqual({
      url: null,
      path: '/suppliers/3/surveys/8',
      page: null,
      mime: null,
    });
    await expect(service.open(asker, 'FEEDBACK_COMMENT', 5, null)).rejects.toMatchObject({ statusCode: 403 });
    expect(notes.feedback).not.toHaveBeenCalled();
    vi.mocked(notes.feedback).mockResolvedValueOnce({ id: 5, quotationId: 31 } as never);
    await expect(
      service.open({ ...asker, canSeeFeedback: true }, 'FEEDBACK_COMMENT', 5, null),
    ).resolves.toMatchObject({ path: '/quotes/31/feedback' });
  });

  it('Sale / quản trị (categories null) mở được mọi loại dịch vụ', async () => {
    const all = createSourceOpenService({ db: fakeDb, categoriesOf: async () => null });
    vi.mocked(files.contract).mockResolvedValueOnce({ ...contract, serviceCategory: 'TRANSPORT' });
    await expect(all.open(asker, 'CONTRACT_DOC', 14, null)).resolves.toMatchObject({
      url: contract.documentUrl,
    });
  });

  it('mime theo đuôi file', () => {
    expect(mimeOf('https://res.cloudinary.com/x/a.DOCX')).toContain('wordprocessingml');
    expect(mimeOf('https://res.cloudinary.com/x/a')).toBeNull();
    expect(mimeOf('không phải url')).toBeNull();
  });
});
