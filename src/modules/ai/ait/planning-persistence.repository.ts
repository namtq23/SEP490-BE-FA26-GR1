import type { Executor } from '../../../db/database.js';
import { toursRepository as tours } from '../../tours/tours.repository.js';
import { tourDaysRepository } from '../../tours/tour-days.repository.js';
import { rootCode, nextCopyNumber } from '../../tours/tour-code.js';
import { BusinessRuleError, NotFoundError } from '../../../shared/errors/index.js';
import type { DayInput } from '../../tours/tours.schemas.js';
import type { ItineraryPlan } from './planning.types.js';

/** Khoá tra đơn vị tính của giá xe: tuyến + loại xe (null khi chưa chọn loại). */
export const transportUnitKey = (routeId: number, vehicleTypeId: number | null | undefined) =>
  `${routeId}:${vehicleTypeId ?? ''}`;

/**
 * Đơn vị tính theo giá xe hiện có (vd PACKAGE), để báo giá từ tour khớp đơn vị và không rơi về "chờ giá".
 * Giá mới nhất thắng; tuyến chưa có giá thì không có khoá và dòng xe giữ đơn vị mặc định.
 */
export async function transportUnits(db: Executor, plan: ItineraryPlan) {
  const routeIds = [
    ...new Set(
      plan.days.flatMap((d) => d.items.flatMap((i) => (i.vehicleRouteId ? [i.vehicleRouteId] : []))),
    ),
  ];
  const units = new Map<string, string>();
  if (!routeIds.length) return units;
  const rows = await db
    .selectFrom('vPriceRepository')
    .select(['vehicleRouteId', 'vehicleTypeId', 'pricingUnit'])
    .where('serviceCategory', '=', 'TRANSPORT')
    .where('vehicleRouteId', 'in', routeIds)
    .where('pricingUnit', 'is not', null)
    .orderBy('validFrom', 'desc')
    .execute();
  for (const r of rows) {
    const key = transportUnitKey(r.vehicleRouteId!, r.vehicleTypeId);
    if (!units.has(key)) units.set(key, r.pricingUnit!);
  }
  return units;
}

export function dayInput(day: ItineraryPlan['days'][number], units = new Map<string, string>()): DayInput {
  return {
    title: day.title,
    description: [
      day.description,
      ...day.items.filter((i) => i.note.trim()).map((i) => `${i.name}: ${i.note}`),
    ]
      .filter(Boolean)
      .join('\n'),
    administrativeAreaId: day.area.id,
    administrativeAreaIds: [...new Set([day.area.id, ...(day.overnightArea ? [day.overnightArea.id] : [])])],
    nights: day.overnightArea ? 1 : 0,
    items: day.items.map((i) => ({
      description: (i.name || i.note).slice(0, 200),
      serviceCategory: i.kind,
      quantity: null,
      unit:
        i.kind === 'ACCOMMODATION'
          ? 'ROOM'
          : i.kind === 'TRANSPORT'
            ? (units.get(transportUnitKey(i.vehicleRouteId!, i.vehicleTypeId)) ?? 'TRIP')
            : 'PAX',
      meals: i.meals,
      resource: {
        category: i.kind,
        id: (i.roomTypeId ?? i.menuPackageId ?? i.ticketTypeId ?? i.vehicleRouteId)!,
        ...(i.vehicleTypeId ? { vehicleTypeId: i.vehicleTypeId } : {}),
      },
    })),
  };
}

type PlanDay = ItineraryPlan['days'][number];
/** What a day writes to tour_day/tour_item; equal fingerprints mean the copied day can stay untouched. */
export const dayFingerprint = (d: PlanDay) =>
  JSON.stringify({
    title: d.title,
    description: d.description,
    area: d.area.id,
    overnight: d.overnightArea?.id ?? null,
    items: d.items.map((i) => [
      i.kind,
      i.roomTypeId ?? i.menuPackageId ?? i.ticketTypeId ?? i.vehicleRouteId ?? null,
      i.vehicleTypeId ?? null,
      i.meals,
      i.note,
    ]),
  });
/** Days that must be rewritten on the copy: changed or new vs the template plan (§9.8 apply). */
export function changedDays(plan: ItineraryPlan, basePlan: ItineraryPlan | null | undefined) {
  if (!basePlan) return plan.days.map((d) => d.dayNumber);
  return plan.days
    .filter((d) => {
      const before = basePlan.days.find((b) => b.dayNumber === d.dayNumber);
      return !before || dayFingerprint(before) !== dayFingerprint(d);
    })
    .map((d) => d.dayNumber);
}

/**
 * Called only inside an actor-bound transaction (real apply or rolled-back estimate).
 * With a base tour the copy keeps untouched days exactly as duplicated (visa items, quantities, notes);
 * only changed/added days are rewritten and removed days are dropped.
 */
export async function writePlanTour(
  db: Executor,
  actorId: number,
  requestId: number,
  plan: ItineraryPlan,
  baseTourId: number | null,
  name?: string,
  basePlan?: ItineraryPlan | null,
) {
  let rewrite = plan.days.map((d) => d.dayNumber);
  let id: number;
  if (baseTourId) {
    const base = await tours.find(db, baseTourId, actorId);
    if (!base) throw new NotFoundError('tour mẫu', baseTourId);
    if (base.status === 'ARCHIVED') throw new BusinessRuleError('Tour đã lưu trữ.');
    const root = rootCode(base.code);
    const rootTour = await db.selectFrom('tour').select('id').where('code', '=', root).executeTakeFirst();
    await tours.lock(db, rootTour?.id ?? baseTourId);
    const n = nextCopyNumber(root, await tours.copyCodes(db, root));
    id = await tours.duplicate(db, actorId, baseTourId, { name: name ?? plan.title, code: `${root}-BS${n}` });
    rewrite = changedDays(plan, basePlan);
    // Clear changed days and days beyond the new length before resizing.
    const old = await tours.days(db, id);
    for (const day of old)
      if (day.dayNumber > plan.days.length || rewrite.includes(day.dayNumber))
        await tourDaysRepository.clear(db, id, day.dayNumber);
    await tours.resize(db, id, base.durationDays, plan.days.length);
    await tours.update(db, id, { name: name ?? plan.title, durationDays: plan.days.length });
    await db.updateTable('tour').set({ tourRequestId: requestId }).where('id', '=', id).execute();
  } else
    id = await tours.create(db, actorId, {
      name: name ?? plan.title,
      durationDays: plan.days.length,
      dayTitles: plan.days.map((d) => d.title),
      tourRequestId: requestId,
    });
  const units = await transportUnits(db, plan);
  for (const day of plan.days)
    if (rewrite.includes(day.dayNumber))
      await tourDaysRepository.save(db, id, day.dayNumber, dayInput(day, units));
  const result = await tours.find(db, id, actorId);
  return { tourId: id, tourCode: result!.code };
}
