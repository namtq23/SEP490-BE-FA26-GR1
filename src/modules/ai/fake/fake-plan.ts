import type { PlanCandidate, PlanRules } from '../ait/planning.types.js';

/** Bằng chứng feedback BE gửi kèm (rủi ro/thế mạnh của tour mẫu với thị trường của yêu cầu). */
interface Evidence {
  target: { type: string; id: number; name?: string };
  aspect: string;
  score: number;
  groupCount: number;
  feedbackIds: number[];
}
interface PlanInput {
  rules: PlanRules;
  areas: { id: number; name: string; ref: string }[];
  candidates: PlanCandidate[];
  FEEDBACK?: Evidence[];
}
interface Why {
  text: string;
  feedbackIds: number[];
}

const KIND: Record<string, string> = {
  RESTAURANT: 'DINING',
  HOTEL: 'ACCOMMODATION',
  ATTRACTION: 'ATTRACTION',
};
const ASPECT_VI: Record<string, string> = {
  FOOD_DIETARY: 'ăn kiêng/món chay',
  FOOD_TASTE: 'khẩu vị',
  FOOD_QUALITY: 'chất lượng bữa ăn',
  PACE: 'nhịp độ, đi bộ nhiều',
  HOTEL_QUALITY: 'chất lượng khách sạn',
};

const key = (s: string) =>
  s
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .replace(/đ/gi, 'd')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '');

/**
 * Lịch trình giả theo đúng khung ngày và các luật kiểm tra (khu vực, ngày có giá, nhãn ăn kiêng, không mua sắm,
 * điểm khách yêu cầu, không lặp điểm/nhà hàng liền nhau). Dùng bằng chứng FEEDBACK: tránh dịch vụ thị trường chê,
 * giữ dịch vụ được khen, ghi "Vì sao" kèm feedbackIds. Chỉ để chạy thử luồng, không phản ánh chất lượng model.
 */
export function fakeItinerary(user: string) {
  const input = JSON.parse(user.split('\nREPAIR:')[0]!) as PlanInput;
  const { rules, candidates } = input;
  const evidence = input.FEEDBACK ?? [];
  const areaName = new Map(input.areas.map((a) => [a.id, a.name]));
  const hits = (c: PlanCandidate, sign: number) =>
    evidence.filter(
      (e) => KIND[e.target.type] === c.kind && e.target.id === c.targetId && Math.sign(e.score) === sign,
    );
  const usedAttractions = new Set<number>();
  let lastRestaurant: string | undefined;
  const ok = (c: PlanCandidate, day: number) =>
    c.validDays.includes(day) && !(rules.noShopping && c.tags.includes('SHOPPING'));
  // Ưu tiên: không bị thị trường chê, rồi điểm ưa thích cao.
  const best = (list: PlanCandidate[]) =>
    [...list].sort((a, b) => hits(a, -1).length - hits(b, -1).length || b.prefScore - a.prefScore);

  const days = rules.expectedAreas.map((d, index) => {
    const items: Record<string, unknown>[] = [];
    const why: Why[] = [];
    const noted = new Set<string>();
    const avoided = (pool: PlanCandidate[], chosen: PlanCandidate) => {
      for (const c of pool)
        for (const e of hits(c, -1))
          if (
            c !== chosen &&
            !noted.has(`${e.target.type}:${e.target.id}`) &&
            noted.add(`${e.target.type}:${e.target.id}`)
          )
            why.push({
              text: `Tránh ${e.target.name || c.name}: ${e.groupCount} đoàn thị trường này chê ${ASPECT_VI[e.aspect] ?? e.aspect}.`,
              feedbackIds: e.feedbackIds.slice(0, 10),
            });
    };
    const add = (
      c: PlanCandidate,
      meals: string[],
      source: string,
      pool: PlanCandidate[] = [],
      note = '',
    ) => {
      const praised = hits(c, 1)[0];
      const replaced = pool.some((x) => x !== c && hits(x, -1).length);
      items.push({
        ref: c.ref,
        kind: c.kind,
        meals,
        note,
        source: praised ? 'MARKET_STRENGTH' : replaced ? 'MARKET_RISK' : source,
      });
      if (praised)
        why.push({
          text: `Giữ ${c.name}: ${praised.groupCount} đoàn thị trường này khen ${ASPECT_VI[praised.aspect] ?? praised.aspect}.`,
          feedbackIds: praised.feedbackIds.slice(0, 10),
        });
      avoided(pool, c);
    };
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
      if (route) add(route, [], 'TEMPLATE', [], 'Xe giả lập nối hai khu vực');
    }
    const musts = rules.musts.filter((m) => m.day === d.day);
    for (const must of musts) {
      const c = candidates.find(
        (x) => x.kind === 'ATTRACTION' && x.targetId === must.targetId && ok(x, d.day),
      );
      if (c && c.areaId === d.areaId) {
        add(c, [], 'CUSTOMER', [], `Khách yêu cầu: ${must.name}`);
        usedAttractions.add(c.targetId);
      }
    }
    const extra = Math.max(0, Math.min(2, rules.maxAttractions) - musts.length);
    const sights = best(
      candidates.filter(
        (x) =>
          x.kind === 'ATTRACTION' &&
          x.areaId === d.areaId &&
          ok(x, d.day) &&
          !usedAttractions.has(x.targetId),
      ),
    );
    const pickedSights = sights.filter((x) => !hits(x, -1).length).slice(0, extra);
    for (const c of pickedSights) {
      add(c, [], 'TEMPLATE', sights);
      usedAttractions.add(c.targetId);
    }
    if (!pickedSights.length && sights.length) avoided(sights, sights[0]!);
    const allRestaurants = candidates.filter(
      (x) => x.kind === 'DINING' && x.areaId === d.areaId && ok(x, d.day),
    );
    const restaurants = best(
      allRestaurants.filter((x) => rules.dietary.every((tag) => x.tags.includes(tag))),
    );
    for (const meal of ['L', 'D']) {
      const c = restaurants.find((x) => x.ref !== lastRestaurant) ?? restaurants[0];
      if (!c) continue;
      add(c, [meal], rules.dietary.length ? 'DIETARY' : 'TEMPLATE', allRestaurants);
      lastRestaurant = c.ref;
      restaurants.splice(restaurants.indexOf(c), 1);
    }
    const hotels = d.overnightAreaId
      ? candidates.filter((x) => x.kind === 'ACCOMMODATION' && x.areaId === d.overnightAreaId && ok(x, d.day))
      : [];
    const hotel = best(hotels)[0];
    if (hotel) add(hotel, [], 'REQUEST', hotels);
    const name = areaName.get(d.areaId) ?? `khu vực ${d.areaId}`;
    return {
      dayNumber: d.day,
      title: `Ngày ${d.day}: ${name}`,
      areaRef: `K${d.areaId}`,
      overnightAreaRef: d.overnightAreaId ? `K${d.overnightAreaId}` : null,
      items,
      description: `[AI giả lập] Tham quan và nghỉ tại ${name}.`,
      why: why.slice(0, 20),
    };
  });
  return {
    title: '[AI giả lập] Lịch trình nháp',
    days,
    assumptions: ['Nháp do AI giả lập tạo để chạy thử luồng; không phản ánh chất lượng model thật.'],
    openQuestions: [],
  };
}
