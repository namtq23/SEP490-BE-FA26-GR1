import { sql } from 'kysely';
import type { Executor } from '../../db/database.js';
import { BusinessRuleError } from '../../shared/errors/index.js';
import type { DayInput } from './tours.schemas.js';
import { tourResourcesRepository } from './tour-resources.repository.js';
import { isVisa, rejectVisa } from './visa-policy.js';
import { normalizeMeals } from './tour-meals.js';

export const tourDaysRepository = {
  async save(db: Executor, tourId: number, dayNumber: number, input: DayInput) {
    const areaIds =
      input.administrativeAreaIds !== undefined
        ? Array.from(new Set(input.administrativeAreaIds))
        : input.administrativeAreaId !== undefined
          ? input.administrativeAreaId
            ? [input.administrativeAreaId]
            : []
          : undefined;
    if (areaIds && areaIds.length > 0) {
      const found = await db.selectFrom('administrativeArea').select('id').where('id', 'in', areaIds).execute();
      if (found.length !== areaIds.length) throw new BusinessRuleError('Khu vực không tồn tại.');
    }
    // Khu vực / số đêm: không gửi = giữ nguyên giá trị đang có.
    const optional = {
      ...(areaIds !== undefined && { administrativeAreaId: areaIds[0] ?? null }),
      ...(input.nights !== undefined && { nights: input.nights }),
    };
    const day = await db
      .insertInto('tourDay')
      .values({
        tourId,
        dayNumber,
        title: input.title || null,
        description: input.description || null,
        ...optional,
      })
      .onConflict((oc) =>
        oc.columns(['tourId', 'dayNumber']).doUpdateSet({
          title: input.title || null,
          description: input.description || null,
          ...optional,
        }),
      )
      .returning('id')
      .executeTakeFirstOrThrow();
    if (areaIds !== undefined) {
      await sql`DELETE FROM tour_day_area WHERE tour_day_id = ${day.id}`.execute(db);
      if (areaIds.length > 0) {
        const values = sql.join(areaIds.map((aid) => sql`(${day.id}, ${aid})`));
        await sql`INSERT INTO tour_day_area (tour_day_id, administrative_area_id) VALUES ${values} ON CONFLICT DO NOTHING`.execute(
          db,
        );
      }
    }
    const existing = await db.selectFrom('tourItem').selectAll().where('tourDayId', '=', day.id).execute();
    const ids = new Set(existing.map((i) => i.id));
    if (input.items.some((i) => i.id !== undefined && !ids.has(i.id)))
      throw new BusinessRuleError('Dịch vụ không thuộc ngày đang sửa.');
    const keep = new Set(input.items.flatMap((i) => (i.id === undefined ? [] : [i.id])));
    const remove = existing.filter((i) => !keep.has(i.id)).map((i) => i.id);
    if (remove.length) await db.deleteFrom('tourItem').where('id', 'in', remove).execute();
    // Move retained rows beyond the current range before reordering (unique day/order).
    const offset = Math.max(0, ...existing.map((i) => i.itemOrder)) + input.items.length + 1;
    for (let i = 0; i < existing.length; i++) {
      if (keep.has(existing[i]!.id))
        await db
          .updateTable('tourItem')
          .set({ itemOrder: offset + i })
          .where('id', '=', existing[i]!.id)
          .execute();
    }
    for (let i = 0; i < input.items.length; i++) {
      const { id, resource, meals, ...item } = input.items[i]!;
      const old = existing.find((r) => r.id === id);
      // UC-D09: dòng visa cũ giữ nguyên được; không thêm mới hay đổi dòng khác sang visa.
      rejectVisa(isVisa(item.serviceCategory) && !isVisa(old?.serviceCategory));
      // Resource-backed items preserve their category and resource IDs; replacing them requires a dedicated source picker.
      if (
        old &&
        !resource &&
        old.serviceCategory !== item.serviceCategory &&
        [
          old.roomTypeId,
          old.vehicleRouteId,
          old.vehicleTypeId,
          old.visaServiceId,
          old.menuPackageId,
          old.ticketTypeId,
          old.servicePriceId,
        ].some((v) => v !== null)
      )
        throw new BusinessRuleError('Không đổi loại dịch vụ đang liên kết dữ liệu NCC.');
      const refs = resource ? await tourResourcesRepository.resolve(db, resource, item.serviceCategory) : {};
      // Bữa ăn: không gửi = giữ nguyên bữa đang có (nhưng bỏ bữa không còn hợp lệ nếu đổi loại dịch vụ).
      const mealValue =
        meals !== undefined
          ? normalizeMeals(item.serviceCategory, meals)
          : old
            ? normalizeMeals(item.serviceCategory, old.meals)
            : undefined;
      const value = {
        ...item,
        ...refs,
        unit: item.unit || null,
        itemOrder: i + 1,
        ...(mealValue !== undefined && { meals: mealValue }),
      };
      if (id !== undefined)
        await db
          .updateTable('tourItem')
          .set(value)
          .where('id', '=', id)
          .where('tourDayId', '=', day.id)
          .execute();
      else
        await db
          .insertInto('tourItem')
          .values({ ...value, tourDayId: day.id })
          .execute();
    }
  },
  /**
   * Sắp lại nội dung các ngày theo `order` (order[i] = số ngày cũ đứng ở vị trí i+1). Dòng tour_day
   * giữ nguyên số ngày (DB không cho đánh số lại ngày đã có dịch vụ); chỉ tiêu đề, nội dung, khu vực,
   * số đêm và dịch vụ được chuyển sang ngày mới. Dịch vụ đổi `tour_day_id` trong cùng tour — trigger cho phép.
   */
  async reorder(db: Executor, tourId: number, order: number[]) {
    const days = await db
      .selectFrom('tourDay')
      .select(['id', 'dayNumber', 'title', 'description', 'administrativeAreaId', 'nights'])
      .where('tourId', '=', tourId)
      .orderBy('dayNumber')
      .execute();
    const byNumber = new Map(days.map((d) => [d.dayNumber, d]));
    const items = days.length
      ? await db
          .selectFrom('tourItem')
          .select(['id', 'tourDayId'])
          .where(
            'tourDayId',
            'in',
            days.map((d) => d.id),
          )
          .execute()
      : [];
    const itemsOf = (dayId: number) => items.filter((i) => i.tourDayId === dayId).map((i) => i.id);
    // Khoá (tour_day_id, item_order) là duy nhất: tạm cộng OFFSET × số ngày gốc để hai nhóm dịch vụ
    // nằm chung một ngày trong lúc chuyển cũng không trùng thứ tự, xong thì lấy phần dư.
    const OFFSET = 100_000;
    for (const d of days)
      if (itemsOf(d.id).length)
        await db
          .updateTable('tourItem')
          .set((eb) => ({ itemOrder: eb('itemOrder', '+', OFFSET * d.dayNumber) }))
          .where('tourDayId', '=', d.id)
          .execute();
    for (const [index, source] of order.entries()) {
      const target = byNumber.get(index + 1)!;
      const from = byNumber.get(source)!;
      if (source === target.dayNumber) continue;
      await db
        .updateTable('tourDay')
        .set({
          title: from.title,
          description: from.description,
          administrativeAreaId: from.administrativeAreaId,
          nights: from.nights,
        })
        .where('id', '=', target.id)
        .execute();
      const moving = itemsOf(from.id);
      if (moving.length)
        await db.updateTable('tourItem').set({ tourDayId: target.id }).where('id', 'in', moving).execute();
    }
    if (items.length)
      await db
        .updateTable('tourItem')
        .set((eb) => ({ itemOrder: eb('itemOrder', '%', OFFSET) }))
        .where(
          'id',
          'in',
          items.map((i) => i.id),
        )
        .execute();
  },
  /** Xoá trắng một ngày (dịch vụ, tiêu đề, nội dung, khu vực, số đêm) trước khi bỏ ngày đó khỏi tour. */
  async clear(db: Executor, tourId: number, dayNumber: number) {
    const day = await db
      .selectFrom('tourDay')
      .select('id')
      .where('tourId', '=', tourId)
      .where('dayNumber', '=', dayNumber)
      .executeTakeFirst();
    if (!day) return;
    await db.deleteFrom('tourItem').where('tourDayId', '=', day.id).execute();
    await db
      .updateTable('tourDay')
      .set({ title: null, description: null, administrativeAreaId: null, nights: 0 })
      .where('id', '=', day.id)
      .execute();
  },
};
