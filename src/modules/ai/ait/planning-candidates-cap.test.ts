import { describe, expect, it } from 'vitest';
import { capCandidates, MAX_CANDIDATES, MAX_ROUTES } from './planning-candidates-cap.js';
import { planFrame } from './drafts-generate.js';
import type { PlanCandidate } from './planning.types.js';

const base = (id: number, kind: PlanCandidate['kind'], areaId: number | null): PlanCandidate => ({
  ref: '',
  kind,
  id,
  targetId: id,
  name: `S${id}`,
  aliases: [],
  areaId,
  stars: null,
  tags: [],
  suggestedTags: [],
  validDays: [1],
  prefScore: 0,
  popularity: 0,
  hours: null,
  origin: null,
  destination: null,
  vehicleTypeId: null,
  minimumGuests: null,
});
const route = (id: number, origin: string, destination: string, vehicleTypeId: number): PlanCandidate => ({
  ...base(id, 'TRANSPORT', null),
  name: `${origin} – ${destination}`,
  origin,
  destination,
  vehicleTypeId,
});
const AREAS = ['Hà Nội', 'Quảng Ninh', 'Ninh Bình'];

describe('capCandidates', () => {
  it('giữ mỗi tuyến một loại xe (dòng đầu) nên chặng Hạ Long – Ninh Bình không bị cắt', () => {
    // Trước đây: 4 tuyến × 3 loại xe = 12 dòng chung nhóm 10 → tuyến cuối (Hạ Long – Ninh Bình) mất.
    const list = [
      ...[4, 5, 6].map((t) => route(8, 'Hà Nội', 'Ninh Bình', t)),
      ...[4, 5, 6].map((t) => route(9, 'Ninh Bình', 'Hà Nội', t)),
      ...[4, 5, 6].map((t) => route(37, 'Sân bay Nội Bài', 'Hà Nội', t)),
      ...[4, 5, 6].map((t) => route(6, 'Quảng Ninh (Hạ Long)', 'Ninh Bình', t)),
    ];
    const out = capCandidates(list, AREAS);
    expect(out.map((c) => `${c.id}/${c.vehicleTypeId}`)).toEqual(['8/4', '9/4', '6/4', '37/4']);
  });

  it('đưa chặng nối hai tỉnh của yêu cầu lên trước khi phải cắt bớt tuyến', () => {
    const local = Array.from({ length: MAX_ROUTES }, (_, i) => route(100 + i, 'Sân bay', 'Hà Nội', 4));
    const out = capCandidates([...local, route(6, 'Quảng Ninh (Hạ Long)', 'Ninh Bình', 4)], AREAS);
    expect(out).toHaveLength(MAX_ROUTES);
    expect(out[0]!.id).toBe(6);
  });

  it('giữ giới hạn theo tỉnh cho khách sạn/nhà hàng/điểm và chừa chỗ cho tuyến xe', () => {
    const hotels = Array.from({ length: 9 }, (_, i) => base(i + 1, 'ACCOMMODATION', 1));
    const sights = Array.from({ length: 200 }, (_, i) => base(i + 100, 'ATTRACTION', 1 + (i % 20)));
    const out = capCandidates([...hotels, ...sights, route(6, 'Quảng Ninh', 'Ninh Bình', 4)], AREAS);
    expect(out.filter((c) => c.kind === 'ACCOMMODATION')).toHaveLength(6);
    expect(out).toHaveLength(MAX_CANDIDATES);
    expect(out.at(-1)!.kind).toBe('TRANSPORT');
  });
});

describe('planFrame', () => {
  it('liệt kê đủ các ngày bằng mã khu vực K…, ngày cuối không có đêm', () => {
    const frame = planFrame({
      areas: [
        { id: 1, name: 'Hà Nội', ref: 'K1' },
        { id: 17, name: 'Quảng Ninh', ref: 'K17' },
      ],
      rules: {
        expectedAreas: [
          { day: 1, areaId: 1, overnightAreaId: 1 },
          { day: 2, areaId: 17, overnightAreaId: 17 },
          { day: 3, areaId: 1, overnightAreaId: null },
        ],
      } as never,
    });
    expect(frame).toEqual([
      { dayNumber: 1, areaRef: 'K1', overnightAreaRef: 'K1' },
      { dayNumber: 2, areaRef: 'K17', overnightAreaRef: 'K17' },
      { dayNumber: 3, areaRef: 'K1', overnightAreaRef: null },
    ]);
  });
});
