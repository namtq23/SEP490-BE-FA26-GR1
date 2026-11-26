import { sql, type Insertable, type Updateable } from 'kysely';
import type { DB, Executor } from '../../db/database.js';
import { offsetOf } from '../../shared/http/pagination.js';
import { compact, hasKeys } from '../../shared/object.js';
import type { VehicleRouteListQuery } from './transport.schemas.js';

const ROUTE_COLUMNS = [
  'id',
  'supplierId',
  'name',
  'origin',
  'destination',
  'distanceKm',
  'standardHours',
  'isActive',
] as const;

const n = (v: unknown) => Number(v ?? 0);

export const transportRepository = {
  listBySupplier: (db: Executor, supplierId: number) =>
    db
      .selectFrom('vehicleRoute')
      .select(ROUTE_COLUMNS)
      .where('supplierId', '=', supplierId)
      .orderBy('name')
      .orderBy('id')
      .execute(),

  /** BE-TRN-03: tra cứu toàn hệ thống kèm NCC (join, không N+1). */
  async search(db: Executor, q: VehicleRouteListQuery) {
    let base = db.selectFrom('vehicleRoute as r').innerJoin('supplier as s', 's.id', 'r.supplierId');
    if (q.supplierId) base = base.where('r.supplierId', '=', q.supplierId);
    if (q.supplierStatus) base = base.where('s.status', '=', q.supplierStatus);
    if (q.search) {
      const term = `%${q.search}%`;
      base = base.where((eb) =>
        eb.or([
          eb('r.name', 'ilike', term),
          eb('r.origin', 'ilike', term),
          eb('r.destination', 'ilike', term),
        ]),
      );
    }
    const [rows, count] = await Promise.all([
      base
        .select([
          'r.id',
          'r.supplierId',
          'r.name',
          'r.origin',
          'r.destination',
          'r.distanceKm',
          'r.standardHours',
          'r.isActive',
          's.code as supplierCode',
          's.name as supplierName',
          's.status as supplierStatus',
        ])
        .orderBy('r.name')
        .orderBy('r.id')
        .limit(q.pageSize)
        .offset(offsetOf(q))
        .execute(),
      base.select((eb) => eb.fn.countAll<number>().as('total')).executeTakeFirstOrThrow(),
    ]);
    return { rows, total: n(count.total) };
  },

  find: (db: Executor, id: number) =>
    db.selectFrom('vehicleRoute').select(ROUTE_COLUMNS).where('id', '=', id).executeTakeFirst(),

  findSupplierOf: (db: Executor, supplierId: number) =>
    db
      .selectFrom('supplier')
      .select(['id', 'code', 'name', 'status'])
      .where('id', '=', supplierId)
      .executeTakeFirstOrThrow(),

  /** BE-TRN-04: loại xe đã có giá đang dùng (giá không ghi loại xe không tính), sắp theo số chỗ. */
  pricedVehicleTypes: (db: Executor, routeId: number) =>
    db
      .selectFrom('servicePrice as p')
      .innerJoin('vehicleType as vt', 'vt.id', 'p.vehicleTypeId')
      .select((eb) => [
        'vt.id',
        'vt.name',
        'vt.seatCapacity',
        eb.fn.countAll<number>().as('activePriceCount'),
      ])
      .where('p.vehicleRouteId', '=', routeId)
      .where('p.isActive', '=', true)
      .groupBy(['vt.id', 'vt.name', 'vt.seatCapacity'])
      .orderBy('vt.seatCapacity')
      .orderBy('vt.id')
      .execute(),

  /** Nơi đang dùng tuyến (FK RESTRICT). `tour_group_service` chỉ có ở DB 57 bảng → đếm khi bảng tồn tại. */
  async usage(db: Executor, routeId: number) {
    const count = (table: 'servicePrice' | 'tourItem') =>
      db
        .selectFrom(table)
        .select((eb) => eb.fn.countAll<number>().as('n'))
        .where('vehicleRouteId', '=', routeId)
        .executeTakeFirstOrThrow();
    const [prices, items, group] = await Promise.all([
      count('servicePrice'),
      count('tourItem'),
      sql<{ n: string | null }>`
        SELECT CASE WHEN to_regclass('bbk_travel.tour_group_service') IS NULL THEN 0
          ELSE (SELECT count(*) FROM bbk_travel.tour_group_service WHERE vehicle_route_id = ${routeId}) END AS n`.execute(
        db,
      ),
    ]);
    return {
      servicePriceCount: n(prices.n),
      tourItemCount: n(items.n),
      tourGroupServiceCount: n(group.rows[0]?.n),
    };
  },

  insert: (db: Executor, v: Omit<Insertable<DB['vehicleRoute']>, 'supplierCategory'>) =>
    db.insertInto('vehicleRoute').values(v).returning(ROUTE_COLUMNS).executeTakeFirstOrThrow(),

  update(
    db: Executor,
    id: number,
    v: Omit<Updateable<DB['vehicleRoute']>, 'supplierId' | 'supplierCategory'>,
  ) {
    const values = compact(v);
    if (!hasKeys(values)) return transportRepository.find(db, id);
    return db
      .updateTable('vehicleRoute')
      .set(values)
      .where('id', '=', id)
      .returning(ROUTE_COLUMNS)
      .executeTakeFirst();
  },

  async delete(db: Executor, id: number) {
    await db.deleteFrom('vehicleRoute').where('id', '=', id).execute();
  },

  // ---- Vehicle Types ----
  listVehicleTypes: (db: Executor) =>
    db
      .selectFrom('vehicleType')
      .select(['id', 'name', 'seatCapacity'])
      .where('name', 'not like', 'DEMO-%')
      .orderBy('seatCapacity')
      .orderBy('name')
      .execute(),

  findVehicleType: (db: Executor, id: number) =>
    db
      .selectFrom('vehicleType')
      .select(['id', 'name', 'seatCapacity'])
      .where('id', '=', id)
      .executeTakeFirst(),

  insertVehicleType: (db: Executor, v: Insertable<DB['vehicleType']>) =>
    db
      .insertInto('vehicleType')
      .values(v)
      .returning(['id', 'name', 'seatCapacity'])
      .executeTakeFirstOrThrow(),

  updateVehicleType(db: Executor, id: number, v: Updateable<DB['vehicleType']>) {
    const values = compact(v);
    if (!hasKeys(values)) return transportRepository.findVehicleType(db, id);
    return db
      .updateTable('vehicleType')
      .set(values)
      .where('id', '=', id)
      .returning(['id', 'name', 'seatCapacity'])
      .executeTakeFirst();
  },
};

export type TransportRepository = typeof transportRepository;
