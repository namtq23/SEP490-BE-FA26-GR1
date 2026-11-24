import { sql } from 'kysely';
import type { Executor } from '../../db/database.js';
export const groupTransportRepository = {
  lines: (db: Executor, quotationId: number) =>
    db
      .selectFrom('quotationItem as qi')
      .innerJoin('vActiveQuotationItems as active', 'active.id', 'qi.id')
      .leftJoin('tourItem as ti', 'ti.id', 'qi.tourItemId')
      .leftJoin('tourDay as td', 'td.id', 'ti.tourDayId')
      .leftJoin('servicePrice as sp', 'sp.id', 'qi.servicePriceId')
      .leftJoin('vehicleRoute as vr', (j) =>
        j.onRef('vr.id', '=', sql<number>`coalesce(ti.vehicle_route_id,sp.vehicle_route_id)`),
      )
      .leftJoin('vehicleType as vt', (j) =>
        j.onRef('vt.id', '=', sql<number>`coalesce(ti.vehicle_type_id,sp.vehicle_type_id)`),
      )
      .leftJoin('priceContract as pc', 'pc.id', 'sp.priceContractId')
      .leftJoin('supplier as su', (j) =>
        j.onRef('su.id', '=', sql<number>`coalesce(vr.supplier_id,pc.supplier_id)`),
      )
      .select([
        'qi.id as quotationItemId',
        'qi.name',
        'qi.quantity',
        'qi.unit',
        'qi.occurrenceCount',
        'td.dayNumber',
        'td.title as dayTitle',
        'vr.name as routeName',
        'vr.origin',
        'vr.destination',
        'vt.name as vehicleTypeName',
        'vt.seatCapacity',
        'su.name as supplierName',
      ])
      .where('qi.quotationId', '=', quotationId)
      .where(sql<string>`coalesce(ti.service_category,su.service_category)`, '=', 'TRANSPORT')
      .orderBy('td.dayNumber')
      .orderBy('qi.itemOrder')
      .orderBy('qi.id')
      .execute(),
};
