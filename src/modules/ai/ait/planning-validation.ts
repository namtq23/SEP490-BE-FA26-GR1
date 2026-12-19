import { dietaryLabel } from './planning-dietary.js';
import {
  nameKey,
  type ItineraryPlan,
  type PlanCandidate,
  type PlanIssue,
  type PlanRules,
} from './planning.types.js';

export function validatePlan(plan: ItineraryPlan, candidates: PlanCandidate[], rules: PlanRules) {
  const violations: PlanIssue[] = [];
  const warnings: PlanIssue[] = [];
  const issue = (code: string, message: string, day?: number, ref?: string) =>
    violations.push({ code, message, ...(day ? { day } : {}), ...(ref ? { ref } : {}) });
  const refs = new Map(candidates.map((c) => [c.ref, c]));
  const seen = new Set<number>();
  if (
    plan.days.length !== rules.durationDays ||
    new Set(plan.days.map((d) => d.dayNumber)).size !== rules.durationDays ||
    plan.days.some((d) => d.dayNumber < 1 || d.dayNumber > rules.durationDays)
  )
    issue('DAY_COUNT', `Cần đủ ${rules.durationDays} ngày, đánh số liên tục.`);
  for (const day of plan.days) {
    const expected = rules.expectedAreas.find((e) => e.day === day.dayNumber);
    if (
      !expected ||
      expected.areaId !== day.area.id ||
      expected.overnightAreaId !== (day.overnightArea?.id ?? null)
    )
      issue('WRONG_AREA', 'Khu vực khác khung ngày đã xác định.', day.dayNumber);
    const hotels = day.items.filter((i) => i.kind === 'ACCOMMODATION');
    if (
      day.dayNumber < rules.durationDays &&
      (hotels.length !== 1 || refs.get(hotels[0]?.ref ?? '')?.areaId !== day.overnightArea?.id)
    )
      issue('NIGHT_HOTEL', 'Mỗi đêm cần đúng một khách sạn ở khu vực nghỉ đêm.', day.dayNumber);
    const mealSlots = new Set<string>();
    let drive = 0;
    let unknownDrive = false;
    const departed = plan.days.find((d) => d.dayNumber === day.dayNumber - 1)?.overnightArea?.id;
    for (const item of day.items) {
      const c = refs.get(item.ref);
      if (!c || c.kind !== item.kind) {
        issue('UNKNOWN_REF', 'Dịch vụ không nằm trong danh sách ứng viên.', day.dayNumber, item.ref);
        continue;
      }
      if (!c.validDays.includes(day.dayNumber))
        issue('PRICE_EXPIRED', 'Dịch vụ không còn giá hiệu lực cho ngày sử dụng.', day.dayNumber, item.ref);
      if (
        c.kind !== 'TRANSPORT' &&
        c.areaId !== (c.kind === 'ACCOMMODATION' ? day.overnightArea?.id : day.area.id) &&
        // Ngày chuyển tỉnh: buổi sáng còn tham quan, ăn ở tỉnh vừa rời (vd Đảo Ti Tốp trước khi xe sang Ninh Bình).
        !(c.kind !== 'ACCOMMODATION' && departed && departed !== day.area.id && c.areaId === departed)
      )
        issue('WRONG_AREA', 'Dịch vụ không thuộc khu vực của ngày.', day.dayNumber, item.ref);
      for (const meal of item.meals) {
        if (
          mealSlots.has(meal) ||
          !['DINING', 'ACCOMMODATION'].includes(item.kind) ||
          (item.kind === 'ACCOMMODATION' && meal !== 'B')
        )
          issue('MEAL_SLOT', 'Bữa bị trùng hoặc loại dịch vụ không hỗ trợ bữa này.', day.dayNumber, item.ref);
        mealSlots.add(meal);
      }
      if (c.kind === 'DINING' && item.meals.some((m) => m === 'L' || m === 'D'))
        for (const tag of rules.dietary)
          if (!c.tags.includes(tag))
            issue(
              'DIETARY',
              c.suggestedTags.includes(tag)
                ? `${c.name}: nhãn ${dietaryLabel(tag)} mới do AI gợi ý, chưa xác nhận; cần duyệt nhãn hoặc đổi nhà hàng.`
                : `${c.name}: chưa được xác nhận phục vụ ${dietaryLabel(tag)}; đổi nhà hàng khác.`,
              day.dayNumber,
              item.ref,
            );
      if (rules.noShopping && c.tags.includes('SHOPPING'))
        issue('NO_SHOPPING', 'Yêu cầu không mua sắm.', day.dayNumber, item.ref);
      if (c.kind === 'ATTRACTION') {
        if (
          seen.has(c.targetId) &&
          !rules.musts.some((m) => m.targetId === c.targetId && m.day === day.dayNumber)
        )
          issue('DUPLICATE', 'Điểm tham quan bị lặp trong chuyến.', day.dayNumber, item.ref);
        seen.add(c.targetId);
      }
      if (c.kind === 'TRANSPORT') {
        const previous = plan.days.find((d) => d.dayNumber === day.dayNumber - 1);
        const from = previous?.overnightArea ?? day.area;
        // Giới hạn giờ xe chỉ cho ngày chuyển tỉnh: xe trong một tỉnh (city tour trọn ngày, đón tiễn) là giờ thuê
        // xe phục vụ, không phải giờ khách ngồi di chuyển (quyết định 10/12/2026).
        if (from.id !== day.area.id) {
          if (c.hours === null) unknownDrive = true;
          else drive += Number(c.hours);
        }
        // Route endpoints are free text in current schema: accept only named endpoints matching known areas.
        if (
          from.id !== day.area.id &&
          (!c.origin ||
            !c.destination ||
            !nameKey(c.origin).includes(nameKey(from.name)) ||
            !nameKey(c.destination).includes(nameKey(day.area.name)))
        )
          issue('WRONG_AREA', 'Tuyến xe không nối đúng hai khu vực liên tiếp.', day.dayNumber, item.ref);
      }
    }
    // Bữa trưa/tối khách xin phải có nhà hàng, khi khu vực của ngày có nhà hàng phục vụ được.
    const missing = (rules.meals?.find((m) => m.day === day.dayNumber)?.meals ?? []).filter(
      (m) => !mealSlots.has(m),
    );
    const servable = (areaId: number | undefined) =>
      candidates.some(
        (c) => c.kind === 'DINING' && c.areaId === areaId && c.validDays.includes(day.dayNumber),
      );
    if (missing.length && (servable(day.area.id) || servable(departed)))
      issue(
        'CUSTOMER_MEALS',
        `Thiếu bữa khách yêu cầu: ${missing.map((m) => (m === 'L' ? 'trưa' : 'tối')).join(', ')}.`,
        day.dayNumber,
      );
    if (drive > rules.maxDriveHours)
      issue('TRANSFER_TIME', `Thời gian xe ${drive} giờ vượt ${rules.maxDriveHours} giờ.`, day.dayNumber);
    const prev = plan.days.find((d) => d.dayNumber === day.dayNumber - 1);
    if (
      unknownDrive ||
      (prev?.overnightArea &&
        prev.overnightArea.id !== day.area.id &&
        !day.items.some((i) => i.kind === 'TRANSPORT'))
    )
      warnings.push({
        code: 'UNKNOWN_TRANSFER',
        day: day.dayNumber,
        message: 'Chưa xác định đủ tuyến hoặc thời gian di chuyển.',
      });
  }
  for (const must of rules.musts) {
    const found = plan.days.find(
      (d) =>
        Math.abs(d.dayNumber - must.day) <= 1 &&
        d.items.some(
          (i) => refs.get(i.ref)?.kind === 'ATTRACTION' && refs.get(i.ref)?.targetId === must.targetId,
        ),
    );
    if (!found || (found.dayNumber !== must.day && !found.why.some((w) => w.text.trim())))
      issue('CUSTOMER_MUSTS', `Chưa giữ điểm khách yêu cầu: ${must.name}.`, must.day);
  }
  return { violations, warnings };
}

export function scorePlan(
  plan: ItineraryPlan,
  candidates: PlanCandidate[],
  rules: PlanRules,
  price: number | null,
  budget: number | null,
  missing: number,
) {
  const refs = new Map(candidates.map((c) => [c.ref, c]));
  const items = plan.days.flatMap((d) => d.items);
  const chosen = items.flatMap((i) => (refs.has(i.ref) ? [refs.get(i.ref)!] : []));
  const matched = rules.musts.filter((m) =>
    plan.days.some(
      (d) =>
        Math.abs(d.dayNumber - m.day) <= 1 && d.items.some((i) => refs.get(i.ref)?.targetId === m.targetId),
    ),
  ).length;
  const planAreas = [...new Set(plan.days.map((d) => d.area.id))];
  const requestAreas = rules.requestAreaIds ?? [];
  const jaccard = requestAreas.length
    ? planAreas.filter((a) => requestAreas.includes(a)).length / new Set([...planAreas, ...requestAreas]).size
    : 1;
  const customerMatch =
    rules.mode && rules.mode !== 'FROM_CUSTOMER'
      ? jaccard
      : rules.musts.length
        ? matched / rules.musts.length
        : 1;
  const shift = rules.paceSensitive ? 1 : 0;
  const marketFit = chosen.length
    ? (chosen.reduce((s, c) => s + c.prefScore, 0) / chosen.length + 1) / 2
    : 0.5;
  const crowded = plan.days.filter((d) => {
    const cs = d.items.flatMap((i) => (refs.has(i.ref) ? [refs.get(i.ref)!] : []));
    const attractions = cs.filter((c) => c.kind === 'ATTRACTION').length;
    return (
      attractions > rules.maxAttractions - shift ||
      (cs.reduce((s, c) => s + (c.hours ?? 0), 0) > 3 && attractions > 2 - shift)
    );
  }).length;
  const pace = 1 - crowded / Math.max(1, plan.days.length);
  const budgetScore =
    price === null || budget === null || budget <= 0
      ? 0.5
      : price <= budget * 1.05
        ? 1
        : Math.max(0, 1 - (price / budget - 1.05) / 0.25);
  const menus = chosen.filter((c) => c.kind === 'DINING');
  const repeats = menus.slice(1).filter((c, i) => c.targetId === menus[i]!.targetId).length;
  // "Không 3 bữa liền cùng loại món": each run of 3 consecutive meals with one known cuisine counts once.
  const cuisineOf = (c: PlanCandidate) => c.cuisine?.trim().toLowerCase() || null;
  const sameCuisine = menus
    .slice(2)
    .filter(
      (c, i) =>
        cuisineOf(c) !== null &&
        cuisineOf(c) === cuisineOf(menus[i]!) &&
        cuisineOf(c) === cuisineOf(menus[i + 1]!),
    ).length;
  const scoreParts = {
    customerMatch,
    marketFit,
    pace,
    budget: budgetScore,
    priceCoverage: items.length ? Math.max(0, 1 - missing / items.length) : 0,
    variety: menus.length > 1 ? Math.max(0, 1 - (repeats + sameCuisine) / (menus.length - 1)) : 1,
  };
  const weights = {
    customerMatch: 0.3,
    marketFit: 0.25,
    pace: 0.15,
    budget: 0.15,
    priceCoverage: 0.1,
    variety: 0.05,
  };
  return {
    score:
      Math.round(
        Object.entries(weights).reduce((s, [k, v]) => s + scoreParts[k as keyof typeof scoreParts] * v, 0) *
          10000,
      ) / 10000,
    scoreParts,
  };
}
