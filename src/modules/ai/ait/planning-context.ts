import { dietaryFromText, dietaryNotices } from './planning-dietary.js';
import { z } from '../../../docs/zod.js';
import { BusinessRuleError } from '../../../shared/errors/index.js';
import type { Executor } from '../../../db/database.js';
import type { tourRequestsRepository } from '../../tour-requests/tour-requests.repository.js';
import { toursRepository } from '../../tours/tours.repository.js';
import { requestDraftRepository } from '../../tours/request-draft.repository.js';
import { requestDuration } from '../suggestions/suggestion-text.js';
import { planningCandidatesRepository as repo } from './planning-candidates.repository.js';
import { planningComposeRepository } from './planning-compose.repository.js';
import { composeFrame } from './planning-compose.js';
import {
  nameKey,
  type PlanRules,
  type ItineraryPlan,
  type PlanCandidate,
  type PlanItem,
} from './planning.types.js';
import type { DraftCreate, ModelPlan } from './drafts.schemas.js';

const extractionSchema = z.object({
  itinerary: z
    .array(
      z.object({
        dayNumber: z.number().int(),
        province: z.string().catch(''),
        places: z.array(z.string()).catch([]),
        hotel: z.string().catch(''),
        // Bữa khách xin từng ngày: thiếu trường này thì mô hình không biết khách cần bữa nào.
        meals: z.array(z.enum(['B', 'L', 'D'])).catch([]),
      }),
    )
    .catch([]),
  dietary: z
    .array(
      z.union([z.string(), z.object({ type: z.string().min(1), count: z.number().nullable().optional() })]),
    )
    .default([]),
  noShopping: z.boolean().catch(false),
});
const dietaryTag = (s: string) => {
  const key = nameKey(s);
  if (/vegan|thuan chay/.test(key)) return 'VEGAN_OK';
  if (/vegetarian|chay/.test(key)) return 'VEGETARIAN_OK';
  if (/halal/.test(key)) return 'HALAL';
  if (/jain/.test(key)) return 'JAIN_OK';
  if (/no pork|khong.*heo|khong.*lon/.test(key)) return 'NO_PORK';
  if (/no beef|khong.*bo/.test(key)) return 'NO_BEEF';
  return s.toUpperCase();
};
export async function planningContext(
  db: Executor,
  actorId: number,
  request: NonNullable<Awaited<ReturnType<typeof tourRequestsRepository.get>>>,
  body: DraftCreate,
  /** Áp dụng nháp COMPOSE: giữ khung ngày đã lưu, không dựng lại theo thư viện hiện tại. */
  storedFrame?: number[],
) {
  const checked = extractionSchema.safeParse(request.extraction ?? {});
  if (!checked.success)
    throw new BusinessRuleError('Yêu cầu ăn uống chưa hợp lệ; kiểm tra lại trước khi dựng lịch trình.');
  const extraction = checked.data;
  if (body.mode === 'FROM_CUSTOMER' && !extraction.itinerary.length)
    throw new BusinessRuleError('Yêu cầu chưa có lịch trình từng ngày của khách.');
  if (body.mode === 'FROM_TEMPLATE' && !body.baseTourId)
    throw new BusinessRuleError('Cần chọn lịch trình mẫu.');
  const base = body.baseTourId ? await toursRepository.find(db, body.baseTourId, actorId) : undefined;
  if (body.mode === 'FROM_TEMPLATE' && !base)
    throw new BusinessRuleError('Không xem được lịch trình mẫu này.');
  const baseDays = base ? await toursRepository.days(db, base.id) : [];
  const durationDays = requestDuration(request) ?? base?.durationDays ?? extraction.itinerary.length;
  if (!durationDays || durationDays > 60) throw new BusinessRuleError('Cần xác định số ngày từ 1 đến 60.');
  if (!request.startDate || !request.marketSegmentId)
    throw new BusinessRuleError('Cần ngày đi và phân khúc để chọn dịch vụ có giá.');
  const [allAreas, tier, parameters, paceSensitive, requestAreaIds] = await Promise.all([
    requestDraftRepository.areas(db),
    request.starTierId ? requestDraftRepository.tier(db, request.starTierId) : undefined,
    repo.parameters(db),
    repo.paceSensitive(db, request.marketSegmentId),
    repo.requestAreaIds(db, request.id),
  ]);
  const openQuestions: string[] = [];
  let composed: number[] = [];
  if (body.mode === 'COMPOSE') {
    if (!requestAreaIds.length)
      throw new BusinessRuleError('Cần chọn tỉnh/thành trong yêu cầu để ghép lịch trình.');
    const frame = storedFrame?.length
      ? { dayAreas: storedFrame, dropped: [] }
      : composeFrame(
          requestAreaIds,
          await planningComposeRepository.templateDaysPerArea(db, requestAreaIds),
          durationDays,
        );
    composed = frame.dayAreas;
    if (frame.dropped.length)
      openQuestions.push(
        `Số đêm ít hơn số tỉnh/thành; chưa xếp ${frame.dropped
          .map((id) => allAreas.find((a) => a.id === id)?.name ?? id)
          .join(', ')}. Cần Sale xác nhận.`,
      );
  }
  const expectedAreas: PlanRules['expectedAreas'] = [];
  for (let day = 1; day <= durationDays; day++) {
    const customer = extraction.itinerary.find((d) => d.dayNumber === day);
    const named = customer?.province
      ? allAreas.filter((a) => nameKey(a.name) === nameKey(customer.province))
      : [];
    const baseDay = baseDays.find((d) => d.dayNumber === day) ?? baseDays.at(-1);
    const areaId =
      body.mode === 'FROM_CUSTOMER'
        ? named.length === 1
          ? named[0]!.id
          : // Ngày nhập tay chưa ghi tỉnh: yêu cầu chỉ có một tỉnh/thành thì ngày đó ở tỉnh ấy.
            !customer?.province && requestAreaIds.length === 1
            ? requestAreaIds[0]!
            : null
        : body.mode === 'COMPOSE'
          ? composed[day - 1]
          : baseDay?.administrativeAreaId;
    if (!areaId)
      throw new BusinessRuleError(
        `Chưa xác định được khu vực ngày ${day}; bổ sung tỉnh/thành trước khi dựng nháp.`,
      );
    expectedAreas.push({ day, areaId, overnightAreaId: day < durationDays ? areaId : null });
  }
  const areaIds = [...new Set(expectedAreas.map((d) => d.areaId))];
  const dietary = extraction.dietary.length
    ? extraction.dietary.map((d) => dietaryTag(typeof d === 'string' ? d : d.type))
    : dietaryFromText(request.requirements);
  const candidates = await repo.list(
    db,
    areaIds,
    request.startDate,
    durationDays,
    request.marketSegmentId,
    tier?.stars ?? null,
    request.guestCount ?? request.adultCount ?? 0,
    dietary,
  );
  const musts: PlanRules['musts'] = [];
  if (body.mode === 'FROM_CUSTOMER')
    for (const day of extraction.itinerary) {
      for (const place of day.places) {
        const matches = candidates.filter(
          (c) => c.kind === 'ATTRACTION' && c.aliases.some((a) => nameKey(a) === nameKey(place)),
        );
        const ids = [...new Set(matches.map((c) => c.targetId))];
        if (ids.length === 1) musts.push({ day: day.dayNumber, targetId: ids[0]!, name: place });
        else
          openQuestions.push(
            `Ngày ${day.dayNumber}: chưa khớp duy nhất điểm “${place}” với dịch vụ có giá; cần Sale xác nhận.`,
          );
      }
      if (
        day.hotel &&
        !candidates.some(
          (c) => c.kind === 'ACCOMMODATION' && c.aliases.some((a) => nameKey(a) === nameKey(day.hotel)),
        )
      )
        openQuestions.push(`Ngày ${day.dayNumber}: chưa khớp khách sạn “${day.hotel}”; cần Sale xác nhận.`);
    }
  const rules: PlanRules = {
    durationDays,
    noShopping: extraction.noShopping,
    dietary,
    maxDriveHours: Number(parameters.find((p) => p.code === 'AIT_MAX_DRIVE_HOURS')?.value ?? 6),
    maxAttractions: Number(parameters.find((p) => p.code === 'AIT_MAX_ATTRACTIONS_PER_DAY')?.value ?? 4),
    guests: request.guestCount ?? 0,
    musts,
    ...(body.mode === 'FROM_CUSTOMER' && {
      meals: extraction.itinerary
        .map((d) => ({ day: d.dayNumber, meals: d.meals.filter((m) => m !== 'B') }))
        .filter((d) => d.meals.length),
    }),
    expectedAreas,
    requestAreaIds,
    mode: body.mode,
    paceSensitive,
  };
  const areas = areaIds.map((id) => ({ id, name: allAreas.find((a) => a.id === id)!.name, ref: `K${id}` }));
  // Báo trước khu vực không có nhà hàng phục vụ đủ chế độ ăn (nháp để trống bữa ở đó).
  const notices = dietaryNotices(areas, candidates, dietary);
  return { candidates, rules, areas, openQuestions, notices, extraction, base, baseDays };
}
export type PlanningContext = Awaited<ReturnType<typeof planningContext>>;

export function mappedItem(
  c: PlanCandidate,
  note = '',
  meals: PlanItem['meals'] = [],
  source: PlanItem['source'] = 'TEMPLATE',
): PlanItem {
  const ids =
    c.kind === 'ACCOMMODATION'
      ? { roomTypeId: c.id, hotelId: c.targetId }
      : c.kind === 'DINING'
        ? { menuPackageId: c.id, restaurantId: c.targetId }
        : c.kind === 'ATTRACTION'
          ? { ticketTypeId: c.id, attractionId: c.targetId }
          : { vehicleRouteId: c.id, vehicleTypeId: c.vehicleTypeId };
  return { ref: c.ref, kind: c.kind, name: c.name, meals, note, source, ...ids };
}
export function mapPlan(
  model: ModelPlan,
  context: PlanningContext,
  allowedFeedbackIds: Set<number>,
): ItineraryPlan {
  return {
    title: model.title,
    days: model.days.map((d) => ({
      dayNumber: d.dayNumber,
      title: d.title,
      area: context.areas.find((a) => a.ref === d.areaRef) ?? { id: 0, name: d.areaRef },
      overnightArea: d.overnightAreaRef
        ? (context.areas.find((a) => a.ref === d.overnightAreaRef) ?? { id: 0, name: d.overnightAreaRef })
        : null,
      items: d.items.map((i) => {
        const c = context.candidates.find((c) => c.ref === i.ref);
        return c ? mappedItem(c, i.note, i.meals, i.source) : { ...i, name: i.ref };
      }),
      description: d.description,
      why: d.why.filter((w) => w.feedbackIds.every((id) => allowedFeedbackIds.has(id))),
    })),
    assumptions: model.assumptions,
    openQuestions: [...model.openQuestions, ...context.openQuestions],
  };
}
