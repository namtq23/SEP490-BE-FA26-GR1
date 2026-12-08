import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeDb } from '../../../test/helpers/fakes.js';
import { buildRequestDraft } from './request-draft.js';
import { requestDraftRepository as repo } from './request-draft.repository.js';
import { tourQuotationRepository } from './tour-quotation.repository.js';
import { DayInputSchema } from './tours.schemas.js';

vi.mock('./request-draft.repository.js', () => ({
  requestDraftRepository: { areas: vi.fn(), rooms: vi.fn(), tickets: vi.fn(), menus: vi.fn(), tier: vi.fn() },
}));

const request: Parameters<typeof buildRequestDraft>[1] = {
  startDate: '2026-12-06',
  endDate: '2026-12-10',
  nights: 4,
  marketSegmentId: 9,
  areaIds: [1],
  guestCount: 20,
  guideCount: 1,
  requirements: null,
  starTierId: 5,
  extraction: {
    itinerary: [
      { dayNumber: 1, title: 'Hà Nội – Phú Quốc', province: 'Phú Quốc', hotel: 'Đảo Xanh', meals: ['D'] },
      { dayNumber: 2, title: 'Tham quan', province: 'Phú Quốc', places: ['Cáp treo'], meals: ['B', 'L'] },
      { dayNumber: 3, title: 'Tham quan thành phố' },
      { dayNumber: 4, title: 'Tự do' },
      { dayNumber: 5, title: 'Về Hà Nội', hotel: '溫暖的家', meals: ['B'] },
    ],
  },
};

const ticket = {
  id: 21,
  venueId: 40,
  name: 'Cáp treo',
  nameEn: null,
  nameZh: null,
  option: 'Vé người lớn',
  administrativeAreaId: 2,
};

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(repo.areas).mockResolvedValue([
    { id: 1, name: 'An Giang', parentId: null },
    { id: 2, name: 'Phú Quốc', parentId: 1 },
    { id: 3, name: 'Đà Nẵng', parentId: null },
  ]);
  vi.mocked(repo.tier).mockResolvedValue({ stars: 5, equivalentTier: 'INTERNATIONAL' });
  vi.mocked(repo.rooms).mockResolvedValue([
    {
      id: 14,
      venueId: 30,
      name: 'Đảo Xanh',
      nameEn: null,
      nameZh: null,
      option: 'Deluxe',
      administrativeAreaId: 2,
      starRating: 5,
      equivalentTier: 'INTERNATIONAL',
    },
  ]);
  vi.mocked(repo.tickets).mockResolvedValue([ticket]);
  vi.mocked(repo.menus).mockResolvedValue([]);
  vi.spyOn(tourQuotationRepository, 'eligiblePrices').mockResolvedValue([] as never[]);
});

describe('request draft itinerary', () => {
  it('matches a menu for the requested meal and team size, and defers special dietary requirements', async () => {
    vi.mocked(tourQuotationRepository.eligiblePrices).mockResolvedValue([{}] as never[]);
    vi.mocked(repo.menus).mockResolvedValue([
      {
        id: 22,
        venueId: 41,
        name: 'Bếp Đảo',
        option: 'Set trưa',
        mealType: 'LUNCH',
        minimumGuests: 15,
        administrativeAreaId: 2,
        menuItems: { minPax: 15, maxPax: 25, items: [{ name: 'Món chính' }] },
      },
    ]);
    const days = await buildRequestDraft(fakeDb, request);
    expect(days[1]?.items).toContainEqual(
      expect.objectContaining({
        resource: { category: 'DINING', id: 22 },
        meals: ['L'],
      }),
    );
    const special = await buildRequestDraft(fakeDb, { ...request, requirements: 'Khách ăn chay' });
    expect(special[1]?.items.find((item) => item.serviceCategory === 'DINING')?.resource).toBeUndefined();
  });
  it('copies five days and four nights, links eligible catalog entries and defers possible duplicate breakfast', async () => {
    vi.mocked(tourQuotationRepository.eligiblePrices).mockResolvedValue([{}] as never[]);
    const days = await buildRequestDraft(fakeDb, request);
    expect(days.map((day) => day.nights)).toEqual([1, 1, 1, 1, 0]);
    expect(days.every((day) => DayInputSchema.safeParse(day).success)).toBe(true);
    expect(days[0]).toMatchObject({ title: 'Hà Nội – Phú Quốc', administrativeAreaIds: [2] });
    expect(days[0]?.items).toContainEqual(
      expect.objectContaining({ resource: { category: 'ACCOMMODATION', id: 14 } }),
    );
    expect(days[1]?.items).toContainEqual(
      expect.objectContaining({ resource: { category: 'ATTRACTION', id: 21 } }),
    );
    expect(
      days[1]?.items.filter((item) => item.serviceCategory === 'DINING').map((item) => item.meals),
    ).toEqual([['L']]);
    expect(days[1]?.description).toContain('phòng đêm trước');
    expect(days[4]?.items).toEqual([]);
  });

  it('keeps requested services unlinked when geography conflicts or prices are missing', async () => {
    const days = await buildRequestDraft(fakeDb, { ...request, areaIds: [3] });
    expect(days[0]?.description).toContain('Cần xác nhận khu vực');
    expect(days[0]?.administrativeAreaIds).toEqual([]);
    expect(days[0]?.items).toContainEqual(expect.objectContaining({ description: 'Đảo Xanh' }));
    expect(days.flatMap((day) => day.items).every((item) => !item.resource)).toBe(true);
    const withArea = await buildRequestDraft(fakeDb, request);
    expect(withArea[1]?.items.find((item) => item.description === 'Cáp treo')?.resource).toBeUndefined();
  });

  it('keeps the itinerary and defers matching when the header duration differs', async () => {
    const days = await buildRequestDraft(fakeDb, { ...request, endDate: '2026-12-09' });
    expect(days).toHaveLength(5);
    expect(days[0]?.description).toContain('chưa khớp');
    expect(days[4]?.title).toBe('Về Hà Nội');
    expect(repo.rooms).not.toHaveBeenCalled();
  });
});
