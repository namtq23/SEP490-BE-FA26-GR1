import type { PlanCandidate, PlanRules } from '../ait/planning.types.js';

interface PlanInput {
  rules: PlanRules;
  areas: { id: number; name: string; ref: string }[];
  candidates: PlanCandidate[];
}

const key = (s: string) =>
  s
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .replace(/đ/gi, 'd')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '');

/**
 * Lịch trình giả theo đúng khung ngày và các luật kiểm tra (khu vực, ngày có giá, nhãn ăn kiêng, không mua sắm,
 * điểm khách yêu cầu, không lặp điểm/nhà hàng liền nhau). Chỉ để chạy thử luồng, không phản ánh chất lượng model.
 */
export function fakeItinerary(user: string) {
  const input = JSON.parse(user.split('\nREPAIR:')[0]!) as PlanInput;
  const { rules, candidates } = input;
  const areaName = new Map(input.areas.map((a) => [a.id, a.name]));
  const usedAttractions = new Set<number>();
  let lastRestaurant: string | undefined;
  const ok = (c: PlanCandidate, day: number) =>
    c.validDays.includes(day) && !(rules.noShopping && c.tags.includes('SHOPPING'));
  const best = (list: PlanCandidate[]) => [...list].sort((a, b) => b.prefScore - a.prefScore);

  const days = rules.expectedAreas.map((d, index) => {
    const items: Record<string, unknown>[] = [];
    const add = (c: PlanCandidate, meals: string[], source: string, note = '') =>
      items.push({ ref: c.ref, kind: c.kind, meals, note, source });
    const prev = rules.expectedAreas[index - 1];
    const from = prev?.overnightAreaId ?? prev?.areaId;
    if (from && from !== d.areaId) {
      const route = candidates.find(
        (c) =>
          c.kind === 'TRANSPORT' &&
          ok(c, d.day) &&
          key(c.origin ?? '').includes(key(areaName.get(from) ?? '?')) &&
          key(c.destination ?? '').includes(key(areaName.get(d.areaId) ?? '?')) &&
          (c.hours ?? 0) <= rules.maxDriveHours,
      );
      if (route) add(route, [], 'TEMPLATE', 'Xe giả lập nối hai khu vực');
    }
    const musts = rules.musts.filter((m) => m.day === d.day);
    for (const must of musts) {
      const c = candidates.find(
        (x) => x.kind === 'ATTRACTION' && x.targetId === must.targetId && ok(x, d.day),
      );
      if (c && c.areaId === d.areaId) {
        add(c, [], 'CUSTOMER', `Khách yêu cầu: ${must.name}`);
        usedAttractions.add(c.targetId);
      }
    }
    const extra = Math.max(0, Math.min(2, rules.maxAttractions) - musts.length);
    for (const c of best(
      candidates.filter(
        (x) =>
          x.kind === 'ATTRACTION' &&
          x.areaId === d.areaId &&
          ok(x, d.day) &&
          !usedAttractions.has(x.targetId),
      ),
    ).slice(0, extra)) {
      add(c, [], 'TEMPLATE');
      usedAttractions.add(c.targetId);
    }
    const restaurants = best(
      candidates.filter(
        (x) =>
          x.kind === 'DINING' &&
          x.areaId === d.areaId &&
          ok(x, d.day) &&
          rules.dietary.every((tag) => x.tags.includes(tag)),
      ),
    );
    for (const meal of ['L', 'D']) {
      const c = restaurants.find((x) => x.ref !== lastRestaurant) ?? restaurants[0];
      if (!c) continue;
      add(c, [meal], rules.dietary.length ? 'DIETARY' : 'TEMPLATE');
      lastRestaurant = c.ref;
      restaurants.splice(restaurants.indexOf(c), 1);
    }
    const hotel = d.overnightAreaId
      ? best(
          candidates.filter(
            (x) => x.kind === 'ACCOMMODATION' && x.areaId === d.overnightAreaId && ok(x, d.day),
          ),
        )[0]
      : undefined;
    if (hotel) add(hotel, [], 'REQUEST');
    const name = areaName.get(d.areaId) ?? `khu vực ${d.areaId}`;
    return {
      dayNumber: d.day,
      title: `Ngày ${d.day}: ${name}`,
      areaRef: `K${d.areaId}`,
      overnightAreaRef: d.overnightAreaId ? `K${d.overnightAreaId}` : null,
      items,
      description: `[AI giả lập] Tham quan và nghỉ tại ${name}.`,
      why: [],
    };
  });
  return {
    title: '[AI giả lập] Lịch trình nháp',
    days,
    assumptions: ['Nháp do AI giả lập tạo để chạy thử luồng; không phản ánh chất lượng model thật.'],
    openQuestions: [],
  };
}
