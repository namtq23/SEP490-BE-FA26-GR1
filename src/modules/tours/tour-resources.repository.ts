import type { Executor } from '../../db/database.js';
import { BusinessRuleError } from '../../shared/errors/index.js';
import type { z } from '../../docs/zod.js';
import type { ResourceInputSchema } from './tour-resources.schemas.js';
export type ResourceInput = z.infer<typeof ResourceInputSchema>;
export const tourResourcesRepository = {
  async list(db: Executor, supplierId: number) {
    const supplier = await db
      .selectFrom('supplier')
      .select(['id', 'name', 'serviceCategory'])
      .where('id', '=', supplierId)
      .executeTakeFirst();
    if (!supplier) throw new BusinessRuleError('Nhà cung cấp không tồn tại.');
    const category = supplier.serviceCategory;
    let rows: { id: number; name: string }[] = [];
    if (category === 'ACCOMMODATION')
      rows = await db
        .selectFrom('roomType as rt')
        .innerJoin('hotel as h', 'h.id', 'rt.hotelId')
        .select(['rt.id', 'rt.name', 'h.name as parentName'])
        .where('h.supplierId', '=', supplierId)
        .execute()
        .then((data) => data.map((r) => ({ id: r.id, name: `${r.parentName} · ${r.name}` })));
    if (category === 'DINING')
      rows = await db
        .selectFrom('menuPackage as mp')
        .innerJoin('restaurant as r', 'r.id', 'mp.restaurantId')
        .select(['mp.id', 'mp.name', 'r.name as parentName'])
        .where('r.supplierId', '=', supplierId)
        .where('r.status', '=', 'ACTIVE')
        .execute()
        .then((data) => data.map((r) => ({ id: r.id, name: `${r.parentName} · ${r.name}` })));
    if (category === 'ATTRACTION')
      rows = await db
        .selectFrom('ticketType as tt')
        .innerJoin('attraction as a', 'a.id', 'tt.attractionId')
        .select(['tt.id', 'tt.name', 'a.name as parentName'])
        .where('a.supplierId', '=', supplierId)
        .where('a.status', '=', 'ACTIVE')
        .execute()
        .then((data) => data.map((r) => ({ id: r.id, name: `${r.parentName} · ${r.name}` })));
    if (category === 'TRANSPORT')
      rows = await db
        .selectFrom('vehicleRoute')
        .select(['id', 'name'])
        .where('supplierId', '=', supplierId)
        .execute();
    if (category === 'VISA')
      rows = await db
        .selectFrom('visaService')
        .select(['id', 'name'])
        .where('supplierId', '=', supplierId)
        .execute();
    const vehicleTypes =
      category === 'TRANSPORT'
        ? await db
            .selectFrom('vehicleType')
            .select(['id', 'name', 'seatCapacity'])
            .orderBy('seatCapacity')
            .execute()
        : [];
    return { supplier, resources: rows.sort((a, b) => a.name.localeCompare(b.name)), vehicleTypes };
  },
  async resolve(db: Executor, input: ResourceInput, category: string | null) {
    if (input.category !== category) throw new BusinessRuleError('Loại dịch vụ không khớp tài nguyên NCC.');
    const refs = {
      roomTypeId: null as number | null,
      menuPackageId: null as number | null,
      ticketTypeId: null as number | null,
      vehicleRouteId: null as number | null,
      vehicleTypeId: null as number | null,
      visaServiceId: null as number | null,
      servicePriceId: null,
    };
    let exists = false;
    if (category === 'ACCOMMODATION') {
      exists = !!(await db.selectFrom('roomType').select('id').where('id', '=', input.id).executeTakeFirst());
      refs.roomTypeId = input.id;
    }
    if (category === 'DINING') {
      exists = !!(await db
        .selectFrom('menuPackage')
        .select('id')
        .where('id', '=', input.id)
        .executeTakeFirst());
      refs.menuPackageId = input.id;
    }
    if (category === 'ATTRACTION') {
      exists = !!(await db
        .selectFrom('ticketType')
        .select('id')
        .where('id', '=', input.id)
        .executeTakeFirst());
      refs.ticketTypeId = input.id;
    }
    if (category === 'VISA') {
      exists = !!(await db
        .selectFrom('visaService')
        .select('id')
        .where('id', '=', input.id)
        .executeTakeFirst());
      refs.visaServiceId = input.id;
    }
    if (category === 'TRANSPORT') {
      exists = !!(await db
        .selectFrom('vehicleRoute')
        .select('id')
        .where('id', '=', input.id)
        .executeTakeFirst());
      refs.vehicleRouteId = input.id;
      if (input.vehicleTypeId) {
        if (
          !(await db
            .selectFrom('vehicleType')
            .select('id')
            .where('id', '=', input.vehicleTypeId)
            .executeTakeFirst())
        )
          throw new BusinessRuleError('Loại xe không tồn tại.');
        refs.vehicleTypeId = input.vehicleTypeId;
      }
    }
    if (!exists) throw new BusinessRuleError('Tài nguyên NCC không còn tồn tại. Chọn lại dịch vụ.');
    return refs;
  },
};
