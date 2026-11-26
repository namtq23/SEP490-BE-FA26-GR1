import { describe, expect, it, vi } from 'vitest';
import { fakeDb } from '../../../../test/helpers/fakes.js';
import { buildDraft, hasDateEvidence, requirementsText } from './parse-draft.js';
import type { ParseMappingRepository } from './parse-mapping.repository.js';
import { createParseService } from './parse.service.js';
import type { PdfContent } from './pdf-reader.js';
import { sampleExtraction } from '../../../../test/helpers/ai-fixtures.js';

const provinces = [
  { id: 1, name: 'Hà Nội' },
  { id: 17, name: 'Quảng Ninh' },
  { id: 19, name: 'Ninh Bình' },
  { id: 5, name: 'TP. Hồ Chí Minh' },
];

function setup(
  extraction = sampleExtraction(),
  repoOverrides: Partial<ParseMappingRepository> = {},
  readPdf?: Parameters<typeof createParseService>[0]['readPdf'],
) {
  const repo = {
    provinces: vi.fn(async () => provinces),
    partnerById: vi.fn(async (_db: unknown, id: number) =>
      id === 7 ? { id: 7, code: 'HT', name: 'Happy Travel' } : undefined,
    ),
    partnersByMention: vi.fn(async () => []),
    segmentByCountry: vi.fn(async () => ({ id: 2, name: 'Đài Loan' })),
    starTierByStars: vi.fn(async () => ({ id: 2, name: '4★' })),
    ...repoOverrides,
  } as unknown as ParseMappingRepository;
  const callModel = vi.fn(async () => extraction);
  const core = { assertEnabled: vi.fn(), callModel };
  const service = createParseService({
    db: fakeDb,
    core: core as never,
    maxChars: 8000,
    repo,
    today: () => '2026-11-26',
    readPdf,
  });
  return { service, repo, callModel };
}

const TEXT =
  '30位台灣旅客 + 2位領隊，1月20–23日，河內–下龍灣–寧平，四星酒店，3位素食，預算每人約180美元，不安排購物';

describe('parse service', () => {
  it('maps names to ids by SQL and builds the draft of the spec example', async () => {
    const { service, repo } = setup();
    const r = await service.parse(1, { text: TEXT });
    expect(r.mapped).toEqual({
      partnerCandidates: [],
      areas: [
        { mention: '河內', administrativeAreaId: 1, name: 'Hà Nội' },
        { mention: '下龍灣', administrativeAreaId: 17, name: 'Quảng Ninh' },
        { mention: '寧平', administrativeAreaId: 19, name: 'Ninh Bình' },
      ],
      marketSegmentId: 2,
      starTierId: 2,
    });
    expect(r.draft).toEqual({
      partnerAgentId: null,
      startDate: '2027-01-20',
      endDate: '2027-01-23',
      nights: 3,
      adultCount: 30,
      childCount: 0,
      guideCount: 2,
      areaIds: [1, 17, 19],
      starTierId: 2,
      marketSegmentId: 2,
      budgetPerPerson: 180,
      budgetCurrency: 'USD',
      requirements: '3 khách ăn chay. Không shopping. Khách sạn 4★.',
    });
    expect(r.warnings).toEqual(['Chưa xác định đối tác: chọn trong danh sách.']);
    expect(repo.segmentByCountry).toHaveBeenCalledWith(fakeDb, 'TW');
    expect(repo.starTierByStars).toHaveBeenCalledWith(fakeDb, 4);
  });

  it('sends masked text to the model and restores evidence for the saler', async () => {
    const x = sampleExtraction();
    x.otherRequests = ['Liên hệ [EMAIL_1]'];
    const { service, callModel } = setup(x);
    const r = await service.parse(1, { text: `${TEXT} email: lee@happy.tw` });
    const sent = (callModel.mock.calls[0] as unknown as [{ user: string; schemaName: string }])[0];
    expect(sent.user).toContain('[EMAIL_1]');
    expect(sent.user).not.toContain('lee@happy.tw');
    expect(sent.schemaName).toBe('TourRequestExtraction');
    expect(r.extraction.otherRequests).toEqual(['Liên hệ lee@happy.tw']);
  });

  it('uses the given partner instead of guessing, and 422s an unknown one', async () => {
    const { service, repo } = setup();
    const r = await service.parse(1, { text: TEXT, partnerAgentId: 7 });
    expect(r.draft.partnerAgentId).toBe(7);
    expect(repo.partnersByMention).not.toHaveBeenCalled();
    await expect(service.parse(1, { text: TEXT, partnerAgentId: 99 })).rejects.toMatchObject({
      statusCode: 422,
    });
  });

  it('rejects text shorter than 20 or longer than the limit with 422', async () => {
    const { service, callModel } = setup();
    await expect(service.parse(1, { text: 'quá ngắn' })).rejects.toMatchObject({
      statusCode: 422,
      message: 'Văn bản yêu cầu cần 20–8000 ký tự',
    });
    await expect(service.parse(1, { text: 'x'.repeat(8001) })).rejects.toMatchObject({ statusCode: 422 });
    expect(callModel).not.toHaveBeenCalled();
  });

  it('falls back to the mention when the model gives no province', async () => {
    const x = sampleExtraction();
    x.destinations = [
      { mention: 'Ho Chi Minh', province: null, evidence: null },
      { mention: 'Bangkok', province: null, evidence: null },
    ];
    const { service } = setup(x);
    const r = await service.parse(1, { text: TEXT });
    expect(r.draft.areaIds).toEqual([5]);
    expect(r.warnings).toContain('Chưa xác định tỉnh/thành cho: Bangkok.');
  });
});

const PDF_BASE64 = Buffer.from('%PDF-1.4 giả').toString('base64');
const pdfContent = (over: Partial<PdfContent>): PdfContent => ({
  pages: 3,
  text: '',
  textPages: [],
  imageOnlyPages: [],
  images: [],
  imagePages: [],
  truncated: false,
  ...over,
});

describe('parse service — PDF', () => {
  it('đọc chữ PDF, không gửi ảnh, báo trang ảnh bị bỏ qua và trả text làm sourceText', async () => {
    const { service, callModel } = setup(sampleExtraction(), {}, async () =>
      pdfContent({
        text: `[Trang 2]
${TEXT}`,
        textPages: [2, 3],
        imageOnlyPages: [1],
      }),
    );
    const r = await service.parseFile(1, { fileName: 'yc.pdf', contentBase64: PDF_BASE64 });
    const sent = (callModel.mock.calls[0] as unknown as [{ user: string; images?: string[] }])[0];
    expect(sent.user).toContain('河內');
    expect(sent.images).toBeUndefined();
    expect(r.text).toContain('[Trang 2]');
    expect(r.source).toEqual({
      fileName: 'yc.pdf',
      pages: 3,
      textPages: [2, 3],
      imagePages: [],
      skippedPages: [1],
      truncated: false,
    });
    expect(r.warnings[0]).toBe('Bỏ qua 1 trang chỉ có ảnh (trang 1).');
    expect(r.draft.areaIds).toEqual([1, 17, 19]);
  });

  it('PDF scan: gửi ảnh trang cho model, cảnh báo đọc từ ảnh', async () => {
    const { service, callModel } = setup(sampleExtraction(), {}, async () =>
      pdfContent({
        imageOnlyPages: [1, 2, 3],
        images: ['data:image/png;base64,AA', 'data:image/png;base64,BB'],
        imagePages: [1, 2],
      }),
    );
    const r = await service.parseFile(1, { fileName: 'scan.pdf', contentBase64: PDF_BASE64 });
    const sent = (callModel.mock.calls[0] as unknown as [{ user: string; images?: string[] }])[0];
    expect(sent.images).toHaveLength(2);
    expect(sent.user).toContain('PDF scan');
    expect(r.warnings.slice(0, 2)).toEqual([
      'Đọc chữ từ ảnh trang 1–2: kiểm kỹ số liệu.',
      'Bỏ qua 1 trang chỉ có ảnh (trang 3).',
    ]);
    expect(r.text).toBe('[PDF scan.pdf] đọc từ ảnh trang 1–2');
  });

  it('422 khi PDF không có chữ lẫn ảnh đọc được, hoặc không phải PDF', async () => {
    const { service, callModel } = setup(sampleExtraction(), {}, async () =>
      pdfContent({ imageOnlyPages: [1] }),
    );
    await expect(service.parseFile(1, { fileName: 'x.pdf', contentBase64: PDF_BASE64 })).rejects.toThrow(
      /Không đọc được chữ trong PDF/,
    );
    await expect(
      service.parseFile(1, { fileName: 'x.docx', contentBase64: Buffer.from('PK..').toString('base64') }),
    ).rejects.toThrow(/không phải PDF/);
    expect(callModel).not.toHaveBeenCalled();
  });
});

describe('buildDraft', () => {
  const mapped = { partnerCandidates: [], areas: [], marketSegmentId: null, starTierId: null };

  it('warns about past dates, missing guests and an end date before the start', () => {
    const x = sampleExtraction();
    x.dates = { startDate: '2026-01-10', endDate: '2026-01-05', flexibleDays: null, evidence: null };
    x.guests = { adults: null, children: null, guides: null, evidence: null };
    x.nights = null;
    x.durationDays = null;
    const { draft, warnings } = buildDraft(x, mapped, '2026-11-26');
    expect(draft.endDate).toBeNull();
    expect(warnings).toEqual(
      expect.arrayContaining([
        'Ngày về trước ngày đi: đã bỏ ngày về, hãy kiểm tra.',
        'Ngày đi đã qua.',
        'Thiếu số khách.',
        'Chưa có phân khúc cho thị trường TW: chọn tay.',
      ]),
    );
  });

  it('bỏ ngày model đoán khi đoạn trích không có ngày/tháng (brochure chỉ ghi 五天)', () => {
    const x = sampleExtraction();
    x.dates = {
      startDate: '2026-12-01',
      endDate: '2026-12-05',
      flexibleDays: 0,
      evidence: '越南富国岛五天精品纯玩团',
    };
    const { draft, warnings } = buildDraft(x, mapped, '2026-11-26');
    expect([draft.startDate, draft.endDate]).toEqual([null, null]);
    expect(warnings).toContain('Văn bản không ghi ngày đi cụ thể: đã bỏ ngày AI đoán, hãy nhập tay.');
    expect(warnings).not.toContain('Chưa xác định ngày đi.');
    expect(hasDateEvidence('1月20–23日')).toBe(true);
    expect(hasDateEvidence('khoảng 20 tháng 1')).toBe(true);
    expect(hasDateEvidence('一月下旬')).toBe(true);
    expect(hasDateEvidence('五天四晚')).toBe(false);
  });

  it('derives the end date from nights when only the start is known', () => {
    const x = sampleExtraction();
    x.dates = { startDate: '2027-03-01', endDate: null, flexibleDays: null, evidence: null };
    x.nights = 4;
    expect(buildDraft(x, mapped, '2026-11-26').draft).toMatchObject({ endDate: '2027-03-05', nights: 4 });
  });

  it('drops an invalid currency and writes requirements in Vietnamese', () => {
    const x = sampleExtraction();
    x.budget = { amountPerPerson: 5000, currency: '台幣', evidence: null };
    x.dietary = [{ type: 'HALAL', count: null, note: 'không cồn' }];
    x.otherRequests = ['Muốn đi thuyền đêm'];
    x.noShopping = false;
    x.hotelStars = null;
    expect(buildDraft(x, mapped, '2026-11-26').draft.budgetCurrency).toBeNull();
    expect(requirementsText(x)).toBe('Có khách ăn Halal (không cồn). Muốn đi thuyền đêm.');
  });
});
