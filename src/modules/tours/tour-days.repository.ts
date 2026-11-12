import type { Executor } from '../../db/database.js';
import { BusinessRuleError } from '../../shared/errors/index.js';
import type { DayInput } from './tours.schemas.js';
import { tourResourcesRepository } from './tour-resources.repository.js';

export const tourDaysRepository = {
  async save(db: Executor, tourId: number, dayNumber: number, input: DayInput) {
    const day = await db
      .insertInto('tourDay')
      .values({
        tourId,
        dayNumber,
        title: input.title || null,
        description: input.description || null,
      })
      .onConflict((oc) =>
        oc.columns(['tourId', 'dayNumber']).doUpdateSet({
          title: input.title || null,
          description: input.description || null,
        }),
      )
      .returning('id')
      .executeTakeFirstOrThrow();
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
      const { id, resource, ...item } = input.items[i]!;
      const old = existing.find((r) => r.id === id);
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
      const value = { ...item, ...refs, unit: item.unit || null, itemOrder: i + 1 };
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
};
