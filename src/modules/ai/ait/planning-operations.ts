import { mappedItem, type PlanningContext } from './planning-context.js';
import { resourceId, type ItineraryPlan, type PlanItem, type PlanOperation } from './planning.types.js';
const target = (i: PlanItem) => ({
  type:
    i.kind === 'ACCOMMODATION'
      ? 'HOTEL'
      : i.kind === 'DINING'
        ? 'RESTAURANT'
        : i.kind === 'TRANSPORT'
          ? 'VEHICLE_ROUTE'
          : 'ATTRACTION',
  id: i.hotelId ?? i.restaurantId ?? i.attractionId ?? i.vehicleRouteId ?? 0,
});
export const baseFingerprint = (days: PlanningContext['baseDays']) =>
  JSON.stringify(
    days.map((d) => ({
      day: d.dayNumber,
      title: d.title,
      description: d.description,
      area: d.administrativeAreaId,
      nights: d.nights,
      items: d.items.map((i) => ({
        kind: i.serviceCategory,
        id: i.roomTypeId ?? i.menuPackageId ?? i.ticketTypeId ?? i.vehicleRouteId,
        meals: i.meals,
        description: i.description,
      })),
    })),
  );
export function templatePlan(ctx: PlanningContext): ItineraryPlan | null {
  if (!ctx.base) return null;
  return {
    title: ctx.base.name,
    days: ctx.baseDays.map((d) => ({
      dayNumber: d.dayNumber,
      title: d.title ?? '',
      description: d.description ?? '',
      area: { id: d.administrativeAreaId ?? 0, name: d.areaName ?? '' },
      overnightArea:
        d.dayNumber < ctx.base!.durationDays
          ? { id: d.administrativeAreaId ?? 0, name: d.areaName ?? '' }
          : null,
      why: [],
      items: d.items
        .filter((i) => i.serviceCategory !== 'VISA')
        .map((i) => {
          const id = i.roomTypeId ?? i.menuPackageId ?? i.ticketTypeId ?? i.vehicleRouteId;
          const c = ctx.candidates.find(
            (c) =>
              c.kind === i.serviceCategory &&
              c.id === id &&
              (c.kind !== 'TRANSPORT' || c.vehicleTypeId === i.vehicleTypeId),
          );
          if (c) return mappedItem(c, '', i.meals as PlanItem['meals']);
          return {
            ref: `UNAVAILABLE_${i.id}`,
            kind: i.serviceCategory as PlanItem['kind'],
            name: i.description,
            meals: i.meals as PlanItem['meals'],
            note: '',
            source: 'TEMPLATE' as const,
            ...(i.roomTypeId ? { roomTypeId: i.roomTypeId } : {}),
            ...(i.menuPackageId ? { menuPackageId: i.menuPackageId } : {}),
            ...(i.ticketTypeId ? { ticketTypeId: i.ticketTypeId } : {}),
            ...(i.vehicleRouteId ? { vehicleRouteId: i.vehicleRouteId, vehicleTypeId: i.vehicleTypeId } : {}),
          };
        }),
    })),
    assumptions: [],
    openQuestions: [],
  };
}
export function operations(base: ItineraryPlan | null, plan: ItineraryPlan) {
  if (!base) return [];
  const out: PlanOperation[] = [];
  for (const before of base.days.filter((d) => !plan.days.some((p) => p.dayNumber === d.dayNumber))) {
    out.push({
      opId: `op${out.length + 1}`,
      op: 'REMOVE_DAY',
      day: before.dayNumber,
      from: null,
      to: null,
      source: 'REQUEST',
      reason: 'Điều chỉnh số ngày theo yêu cầu.',
      feedbackIds: [],
      preselected: true,
    });
  }
  for (const day of plan.days) {
    const before = base.days.find((d) => d.dayNumber === day.dayNumber);
    if (!before) {
      out.push({
        opId: `op${out.length + 1}`,
        op: 'ADD_DAY',
        day: day.dayNumber,
        afterDay: day.dayNumber - 1,
        daySnapshot: day,
        from: null,
        to: null,
        source: 'REQUEST',
        reason: 'Bổ sung ngày theo yêu cầu.',
        feedbackIds: [],
        preselected: true,
      });
      continue;
    }
    if (
      before.title !== day.title ||
      before.description !== day.description ||
      before.overnightArea?.id !== day.overnightArea?.id
    ) {
      out.push({
        opId: `op${out.length + 1}`,
        op: 'SET_NOTE',
        day: day.dayNumber,
        daySnapshot: day,
        from: null,
        to: null,
        source: 'REQUEST',
        reason: 'Cập nhật nội dung ngày theo yêu cầu.',
        feedbackIds: [],
        preselected: true,
      });
    }
    for (const kind of ['ACCOMMODATION', 'DINING', 'ATTRACTION', 'TRANSPORT'] as const) {
      const old = before.items.map((i, index) => ({ i, index })).filter((x) => x.i.kind === kind);
      const next = day.items.filter((i) => i.kind === kind);
      for (const [n, item] of next.entries()) {
        const previous = old[n];
        if (!previous) continue;
        const different =
          resourceId(previous.i) !== resourceId(item) || previous.i.vehicleTypeId !== item.vehicleTypeId;
        if (
          !different &&
          JSON.stringify(previous.i.meals) === JSON.stringify(item.meals) &&
          previous.i.note === item.note
        )
          continue;
        out.push({
          opId: `op${out.length + 1}`,
          op: different ? (kind === 'ATTRACTION' ? 'REPLACE_ATTRACTION' : 'SWAP_RESOURCE') : 'SET_MEALS',
          day: day.dayNumber,
          from: target(previous.i),
          to: { ...target(item), name: item.name },
          source: item.source,
          reason: day.why.map((w) => w.text).join('; ') || 'Điều chỉnh theo yêu cầu khách.',
          feedbackIds: [...new Set(day.why.flatMap((w) => w.feedbackIds))],
          preselected: true,
          itemIndex: previous.index,
          item,
        });
      }
    }
  }
  return out;
}
export function selectOperations(base: ItineraryPlan, ops: PlanOperation[], ids: string[]): ItineraryPlan {
  const plan = structuredClone(base);
  const selected = ops.filter((o) => ids.includes(o.opId));
  for (const op of selected.filter((o) => o.op === 'REMOVE_DAY').sort((a, b) => b.day - a.day))
    plan.days = plan.days.filter((d) => d.dayNumber !== op.day);
  for (const op of selected.filter((o) => o.op === 'ADD_DAY').sort((a, b) => a.day - b.day))
    if (op.daySnapshot) plan.days.push(structuredClone(op.daySnapshot));
  plan.days.sort((a, b) => a.dayNumber - b.dayNumber);
  for (const op of selected.filter((o) => o.op !== 'REMOVE_DAY' && o.op !== 'ADD_DAY')) {
    const day = plan.days.find((d) => d.dayNumber === op.day);
    if (day && op.op === 'SET_NOTE' && op.daySnapshot) {
      day.title = op.daySnapshot.title;
      day.description = op.daySnapshot.description;
      day.overnightArea = op.daySnapshot.overnightArea;
      day.why = op.daySnapshot.why;
    } else if (day && op.item && op.itemIndex !== undefined)
      day.items[op.itemIndex] = structuredClone(op.item);
  }
  return plan;
}
