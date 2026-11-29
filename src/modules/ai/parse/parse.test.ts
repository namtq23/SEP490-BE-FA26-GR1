import { describe, expect, it, vi } from 'vitest';
import { fakeDb } from '../../../../test/helpers/fakes.js';
import {
  buildDraft,
  cleanHotel,
  hasDateEvidence,
  mealsFromNotes,
  normalizeItinerary,
  requirementsText,
} from './parse-draft.js';
import type { ParseMappingRepository } from './parse-mapping.repository.js';
import { createParseService } from './parse.service.js';
import { sampleExtraction } from '../../../../test/helpers/ai-fixtures.js';

const provinces = [
  { id: 1, name: 'Hà Nội' },
  { id: 17, name: 'Quảng Ninh' },
  { id: 19, name: 'Ninh Bình' },
  { id: 5, name: 'TP. Hồ Chí Minh' },
];

function setup(extraction = sampleExtraction(), repoOverrides: Partial<ParseMappingRepository> = {}) {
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
      itinerary: [],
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

  it('từ điển địa danh thắng tỉnh model gán sai (河內 bị gán TP.HCM trong lần chạy thật)', async () => {
    const x = sampleExtraction();
    x.destinations = [{ mention: '河內', province: 'TP. Hồ Chí Minh', evidence: '高雄(河內' }];
    const { service } = setup(x);
    const r = await service.parse(1, { text: TEXT });
    expect(r.mapped.areas).toEqual([{ mention: '河內', administrativeAreaId: 1, name: 'Hà Nội' }]);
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
    expect(hasDateEvidence('20-23/01, Ha Noi')).toBe(true);
    expect(hasDateEvidence('around Jan 20')).toBe(true);
    expect(hasDateEvidence('1월 20일 출발')).toBe(true);
    // Chỉ có số ngày hoặc giờ bay: không phải ngày đi.
    expect(hasDateEvidence('富国岛5天4晚纯玩团')).toBe(false);
    expect(hasDateEvidence('第 1 天')).toBe(false);
    expect(hasDateEvidence('9G501 香港→富国岛 16:45/18:35')).toBe(false);
    expect(hasDateEvidence('5 ngày 4 đêm')).toBe(false);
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

  it('không lặp ý mua sắm khi đã có cờ không shopping', () => {
    const x = sampleExtraction();
    x.dietary = [];
    x.hotelStars = null;
    x.noShopping = true;
    x.otherRequests = ['Muốn không có điểm mua sắm', 'Muốn ngắm hoàng hôn'];
    expect(requirementsText(x)).toBe('Không shopping. Muốn ngắm hoàng hôn.');
  });
});

describe('normalizeItinerary — lịch trình khách gửi', () => {
  const day = (n: number, extra: Partial<ReturnType<typeof sampleExtraction>['itinerary'][number]> = {}) => ({
    dayNumber: n,
    title: `Ngày ${n}`,
    places: [],
    province: null,
    hotel: null,
    hotelStars: null,
    mealNotes: { breakfast: null, lunch: null, dinner: null } as Record<
      'breakfast' | 'lunch' | 'dinner',
      string | null
    >,
    ...extra,
  });

  it('sắp theo ngày, bỏ ngày trùng/sai số và ngày rỗng, giữ thứ tự bữa B-L-D', () => {
    const out = normalizeItinerary([
      day(2, {
        hotel: '  Mường Thanh Luxury  Hạ Long ',
        hotelStars: 4,
        mealNotes: { breakfast: '酒店內', lunch: 'XXX', dinner: '沙壩紅瑤族火鍋風味' },
      }),
      day(1, { places: ['Lăng Bác', ' ', 'Phố cổ'], province: 'Hà Nội' }),
      day(2, { title: 'trùng ngày 2' }),
      day(0),
      day(3, { title: '  ', places: [] }),
    ]);
    expect(out).toEqual([
      {
        dayNumber: 1,
        title: 'Ngày 1',
        places: ['Lăng Bác', 'Phố cổ'],
        province: 'Hà Nội',
        hotel: null,
        hotelStars: null,
        meals: [],
      },
      {
        dayNumber: 2,
        title: 'Ngày 2',
        places: [],
        province: null,
        hotel: 'Mường Thanh Luxury Hạ Long',
        hotelStars: 4,
        meals: ['B', 'D'],
      },
    ]);
  });

  it('kết quả cũ không có itinerary thì trả mảng rỗng', () => {
    expect(normalizeItinerary(undefined)).toEqual([]);
  });
});

describe('mealsFromNotes — bữa ăn từ ô nguyên văn', () => {
  it('XXX, tự túc, trên máy bay, để trống là không có bữa', () => {
    expect(mealsFromNotes({ breakfast: 'XXX', lunch: '藍園餐廳合菜', dinner: '老街薩利飯店合菜' })).toEqual([
      'L',
      'D',
    ]);
    expect(mealsFromNotes({ breakfast: '酒店內', lunch: '敬請自理', dinner: '機上' })).toEqual(['B']);
    expect(mealsFromNotes({ breakfast: ' ', lunch: null, dinner: '—' })).toEqual([]);
    expect(mealsFromNotes({ breakfast: '酒店内', lunch: '不含', dinner: '/' })).toEqual(['B']);
    expect(mealsFromNotes(undefined)).toEqual([]);
  });
});

describe('cleanHotel — tên khách sạn từ brochure tiếng Trung', () => {
  it('nối lựa chọn bằng " / ", đổi 或同級 thành "hoặc tương đương", bỏ tên dịch tiếng Trung', () => {
    expect(
      cleanHotel(
        'Aristo International Hotel凱源國際大飯店／或Muong Thanh Grand Lao Hotel孟青老街大飯店／或同級',
      ),
    ).toBe('Aristo International Hotel / Muong Thanh Grand Lao Hotel hoặc tương đương');
    expect(cleanHotel('VENUS TAM DAO HOTEL / 同級')).toBe('VENUS TAM DAO HOTEL hoặc tương đương');
  });

  it('chỉ có tên tiếng Trung thì giữ nguyên; về nhà / "null" thì không có khách sạn', () => {
    expect(cleanHotel('富国岛海岛五星酒店')).toBe('富国岛海岛五星酒店');
    expect(cleanHotel('温暖的家')).toBeNull();
    expect(cleanHotel('null')).toBeNull();
    expect(cleanHotel(null)).toBeNull();
  });
});
