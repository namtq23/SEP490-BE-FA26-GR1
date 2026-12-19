import { describe, it, expect } from 'vitest';
import { validatePlan, scorePlan } from './planning-validation.js';
import { mappedItem } from './planning-context.js';
import type { ItineraryPlan, PlanCandidate, PlanRules } from './planning.types.js';
import { DraftApplySchema, DraftCreateSchema } from './drafts.schemas.js';
const candidate = (patch: Partial<PlanCandidate>): PlanCandidate => ({
  ref: 'R1',
  kind: 'DINING',
  id: 1,
  targetId: 1,
  name: 'Nhà hàng',
  aliases: [],
  areaId: 1,
  stars: null,
  tags: ['VEGETARIAN_OK'],
  suggestedTags: [],
  validDays: [1, 2],
  prefScore: 0,
  popularity: 0,
  hours: null,
  origin: null,
  destination: null,
  vehicleTypeId: null,
  minimumGuests: null,
  ...patch,
});
const candidates = [
  candidate({}),
  candidate({ ref: 'H1', kind: 'ACCOMMODATION', id: 2, targetId: 2 }),
  candidate({ ref: 'A1', kind: 'ATTRACTION', id: 3, targetId: 3 }),
  candidate({ ref: 'V1', kind: 'TRANSPORT', id: 4, targetId: 4, areaId: null, hours: 2 }),
];
const rules: PlanRules = {
  durationDays: 2,
  noShopping: true,
  dietary: ['VEGETARIAN_OK'],
  maxDriveHours: 6,
  maxAttractions: 4,
  guests: 25,
  musts: [{ day: 1, targetId: 3, name: 'Điểm A' }],
  expectedAreas: [
    { day: 1, areaId: 1, overnightAreaId: 1 },
    { day: 2, areaId: 1, overnightAreaId: null },
  ],
};
const plan = (): ItineraryPlan => ({
  title: 'Chương trình',
  days: [
    {
      dayNumber: 1,
      title: 'Ngày 1',
      area: { id: 1, name: 'Hà Nội' },
      overnightArea: { id: 1, name: 'Hà Nội' },
      description: '',
      why: [],
      items: [mappedItem(candidates[0]!, '', ['L']), mappedItem(candidates[1]!), mappedItem(candidates[2]!)],
    },
    {
      dayNumber: 2,
      title: 'Ngày 2',
      area: { id: 1, name: 'Hà Nội' },
      overnightArea: null,
      description: '',
      why: [],
      items: [mappedItem(candidates[0]!, '', ['L'])],
    },
  ],
  assumptions: [],
  openQuestions: [],
});
describe('BE-AIT hard planning validation', () => {
  it('accepts an in-area, priced plan with confirmed dietary coverage', () =>
    expect(validatePlan(plan(), candidates, rules).violations).toEqual([]));
  it.each([
    ['DAY_COUNT', (p: ItineraryPlan) => p.days.pop()],
    [
      'NIGHT_HOTEL',
      (p: ItineraryPlan) => {
        p.days[0]!.items = p.days[0]!.items.filter((i) => i.kind !== 'ACCOMMODATION');
      },
    ],
    [
      'UNKNOWN_REF',
      (p: ItineraryPlan) => {
        p.days[0]!.items[0]!.ref = 'R999';
      },
    ],
    [
      'WRONG_AREA',
      (p: ItineraryPlan) => {
        p.days[0]!.area.id = 2;
      },
    ],
    [
      'MEAL_SLOT',
      (p: ItineraryPlan) => {
        p.days[0]!.items.push(mappedItem(candidates[0]!, '', ['L']));
      },
    ],
    [
      'DUPLICATE',
      (p: ItineraryPlan) => {
        p.days[1]!.items.push(mappedItem(candidates[2]!));
      },
    ],
    [
      'CUSTOMER_MUSTS',
      (p: ItineraryPlan) => {
        p.days[0]!.items = p.days[0]!.items.filter((i) => i.kind !== 'ATTRACTION');
      },
    ],
  ] as const)('detects %s', (code, mutate) => {
    const p = plan();
    mutate(p);
    expect(validatePlan(p, candidates, rules).violations.some((v) => v.code === code)).toBe(true);
  });
  it('does not accept AI-suggested dietary labels as confirmed', () => {
    const cs = candidates.map((c) =>
      c.kind === 'DINING' ? { ...c, tags: [], suggestedTags: ['VEGETARIAN_OK'] } : c,
    );
    expect(validatePlan(plan(), cs, rules).violations.some((v) => v.code === 'DIETARY')).toBe(true);
  });
  it('detects shopping and expired prices independently of model notes', () => {
    const cs = candidates.map((c) =>
      c.kind === 'ATTRACTION' ? { ...c, tags: ['SHOPPING'], validDays: [2] } : c,
    );
    expect(validatePlan(plan(), cs, rules).violations.map((v) => v.code)).toEqual(
      expect.arrayContaining(['NO_SHOPPING', 'PRICE_EXPIRED']),
    );
  });
  it('counts drive hours only on a day that moves to another province', () => {
    const long = candidates.map((c) => (c.kind === 'TRANSPORT' ? { ...c, hours: 8 } : c));
    // Ngày 1 ở Hà Nội: xe trọn ngày 8 giờ trong tỉnh không tính vào giới hạn.
    const city = plan();
    city.days[0]!.items.push(mappedItem(long[3]!));
    expect(validatePlan(city, long, rules).violations.map((v) => v.code)).not.toContain('TRANSFER_TIME');
    // Ngày 2 chuyển sang Quảng Ninh: 8 giờ xe vượt giới hạn 6 giờ.
    const move = plan();
    move.days[1]!.area = { id: 2, name: 'Quảng Ninh' };
    move.days[1]!.items.push(mappedItem(long[3]!));
    expect(validatePlan(move, long, rules).violations.map((v) => v.code)).toContain('TRANSFER_TIME');
  });
  it('lets a transfer day keep a sight or meal in the province it leaves, but not a hotel', () => {
    const qn = (c: PlanCandidate) => ({ ...c, areaId: 2 });
    const list = [
      ...candidates,
      qn({ ...candidates[2]!, ref: 'A2', id: 5, targetId: 5 }),
      qn({ ...candidates[1]!, ref: 'H2', id: 6, targetId: 6 }),
    ];
    const transfer = plan();
    transfer.days[0]!.area = { id: 2, name: 'Quảng Ninh' };
    transfer.days[0]!.overnightArea = { id: 2, name: 'Quảng Ninh' };
    transfer.days[1]!.items.push(mappedItem(list[4]!));
    const areaIssues = (p: ItineraryPlan, day = 2) =>
      validatePlan(p, list, rules).violations.filter(
        (v) => v.code === 'WRONG_AREA' && v.ref && v.day === day,
      );
    expect(areaIssues(transfer)).toEqual([]);
    // Ngày không chuyển tỉnh vẫn chặn dịch vụ tỉnh khác.
    const stay = plan();
    stay.days[1]!.items.push(mappedItem(list[4]!));
    expect(areaIssues(stay).map((v) => v.ref)).toEqual(['A2']);
    const hotel = plan();
    hotel.days[0]!.items[1] = mappedItem(list[5]!);
    expect(areaIssues(hotel, 1).map((v) => v.ref)).toEqual(['H2']);
  });
  it('requires a restaurant for each lunch or dinner the customer asked for, when one can serve', () => {
    const codes = (p: ItineraryPlan, r: PlanRules, list = candidates) =>
      validatePlan(p, list, r).violations.filter((v) => v.code === 'CUSTOMER_MEALS');
    const asked: PlanRules = { ...rules, meals: [{ day: 2, meals: ['L', 'D'] }] };
    // Ngày 2 chỉ có bữa trưa: thiếu bữa tối.
    expect(codes(plan(), asked).map((v) => [v.day, v.message])).toEqual([
      [2, 'Thiếu bữa khách yêu cầu: tối.'],
    ]);
    const both = plan();
    both.days[1]!.items.push(mappedItem(candidate({ ref: 'R2', id: 7, targetId: 7 }), '', ['D']));
    expect(codes(both, asked, [...candidates, candidate({ ref: 'R2', id: 7, targetId: 7 })])).toEqual([]);
    // Khu vực không có nhà hàng nào phục vụ được thì không bắt (đã có cảnh báo chế độ ăn riêng).
    const noRestaurant = candidates.filter((c) => c.kind !== 'DINING');
    const empty = plan();
    empty.days[1]!.items = [];
    expect(codes(empty, asked, noRestaurant)).toEqual([]);
  });
  it('rejects excess drive hours but unknown hours only warn', () => {
    // Ngày 2 chuyển Hà Nội → Quảng Ninh bằng tuyến nối đúng hai tỉnh.
    const leg = { origin: 'Hà Nội', destination: 'Quảng Ninh' };
    const moved: PlanRules = {
      ...rules,
      expectedAreas: [rules.expectedAreas[0]!, { day: 2, areaId: 2, overnightAreaId: null }],
    };
    const p = plan();
    p.days[1]!.area = { id: 2, name: 'Quảng Ninh' };
    p.days[1]!.items.push(mappedItem(candidates[3]!));
    expect(
      validatePlan(
        p,
        candidates.map((c) => (c.kind === 'TRANSPORT' ? { ...c, hours: 7, ...leg } : c)),
        moved,
      ).violations.map((v) => v.code),
    ).toContain('TRANSFER_TIME');
    const checked = validatePlan(
      p,
      candidates.map((c) => (c.kind === 'TRANSPORT' ? { ...c, hours: null, ...leg } : c)),
      moved,
    );
    expect(checked.violations.map((v) => v.code)).not.toContain('TRANSFER_TIME');
    expect(checked.warnings[0]?.code).toBe('UNKNOWN_TRANSFER');
  });
  it('refuses displaced customer musts without a reason', () => {
    const p = plan();
    p.days[0]!.items = p.days[0]!.items.filter((i) => i.kind !== 'ATTRACTION');
    p.days[1]!.items.push(mappedItem(candidates[2]!));
    expect(validatePlan(p, candidates, rules).violations.map((v) => v.code)).toContain('CUSTOMER_MUSTS');
    p.days[1]!.why = [{ text: 'Điểm đóng cửa ngày đầu, chuyển ngày kế tiếp.', feedbackIds: [] }];
    expect(validatePlan(p, candidates, rules).violations).toEqual([]);
  });
  it('scores missing prices and unknown budget conservatively', () => {
    const good = scorePlan(plan(), candidates, rules, 100, 120, 0);
    const poor = scorePlan(plan(), candidates, rules, 200, 120, 3);
    expect(good.score).toBeGreaterThan(poor.score);
    expect(good.scoreParts.marketFit).toBe(0.5);
    expect(scorePlan(plan(), candidates, rules, null, null, 0).scoreParts.budget).toBe(0.5);
  });
  it('§9.4: customerMatch is area Jaccard outside FROM_CUSTOMER; STRONG negative PACE lowers pace thresholds', () => {
    const tmpl = { ...rules, mode: 'FROM_TEMPLATE' as const, requestAreaIds: [1, 2] };
    expect(scorePlan(plan(), candidates, tmpl, 100, 120, 0).scoreParts.customerMatch).toBeCloseTo(0.5, 5);
    const own = { ...rules, mode: 'FROM_CUSTOMER' as const, requestAreaIds: [1, 2] };
    expect(scorePlan(plan(), candidates, own, 100, 120, 0).scoreParts.customerMatch).toBe(
      scorePlan(plan(), candidates, rules, 100, 120, 0).scoreParts.customerMatch,
    );
    const relaxed = scorePlan(plan(), candidates, { ...rules, maxAttractions: 2 }, 100, 120, 0).scoreParts
      .pace;
    const tight = scorePlan(
      plan(),
      candidates,
      { ...rules, maxAttractions: 1, paceSensitive: true },
      100,
      120,
      0,
    ).scoreParts.pace;
    expect(relaxed).toBe(1);
    expect(tight).toBe(0.5);
  });
  it('§9.4 variety: three meals in a row of one cuisine are penalised like a repeated restaurant', () => {
    const dine = (ref: string, targetId: number, cuisine: string | null) =>
      candidate({ ref, id: targetId, targetId, cuisine });
    const run = (cuisines: (string | null)[]) => {
      const cs = cuisines.map((c, i) => dine(`R${i + 1}`, i + 1, c));
      const p = plan();
      p.days = [
        { ...p.days[0]!, items: cs.map((c, i) => mappedItem(c, '', [(['B', 'L', 'D'] as const)[i]!])) },
      ];
      return scorePlan(p, cs, rules, 100, 120, 0).scoreParts.variety;
    };
    expect(run(['Ấn', 'Việt', 'Ấn'])).toBe(1);
    expect(run(['Hải sản', 'hải sản ', 'Hải sản'])).toBe(0.5);
    expect(run([null, null, null])).toBe(1);
  });
  it('Q6: a SUGGESTED dietary tag is still a hard DIETARY issue, with a review hint', () => {
    const cs = [candidate({ tags: [], suggestedTags: ['VEGETARIAN_OK'] }), ...candidates.slice(1)];
    const issue = validatePlan(plan(), cs, rules).violations.find((v) => v.code === 'DIETARY');
    expect(issue?.message).toMatch(/AI gợi ý, chưa xác nhận/);
  });
  it('requires one apply mode and rejects request-controlled operation payloads', () => {
    expect(DraftApplySchema.safeParse({ applyPlan: true, opIds: ['op1'] }).success).toBe(false);
    expect(DraftApplySchema.safeParse({ opIds: ['op1'], item: { roomTypeId: 42 } }).success).toBe(false);
    expect(DraftCreateSchema.parse({ mode: 'FROM_CUSTOMER' }).mode).toBe('FROM_CUSTOMER');
  });
});
