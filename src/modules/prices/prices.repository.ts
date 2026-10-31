import { authRepository } from '../auth/auth.repository.js';
import { sql, type Insertable, type Updateable } from 'kysely';
import type { DB, Executor } from '../../db/database.js';
import { offsetOf } from '../../shared/http/pagination.js';
import { compact, hasKeys } from '../../shared/object.js';
import type { PriceRepositoryQuery, ServicePriceListQuery } from './prices.schemas.js';

export const pricesRepository = {
  // ---------------- Giá dịch vụ (không bao giờ ghi net_price) ----------------
  async listServicePrices(db: Executor, q: ServicePriceListQuery) {
    let base = db.selectFrom('servicePrice');
    if (q.priceContractId) base = base.where('priceContractId', '=', q.priceContractId);
    if (q.roomTypeId) base = base.where('roomTypeId', '=', q.roomTypeId);
    if (q.isActive !== undefined) base = base.where('isActive', '=', q.isActive);
    const [rows, count] = await Promise.all([
      base
        .selectAll()
        .orderBy('validFrom', 'desc')
        .orderBy('id')
        .limit(q.pageSize)
        .offset(offsetOf(q))
        .execute(),
      base.select((eb) => eb.fn.countAll<number>().as('total')).executeTakeFirstOrThrow(),
    ]);
    return { rows, total: count.total };
  },

  findServicePrice: (db: Executor, id: number) =>
    db.selectFrom('servicePrice').selectAll().where('id', '=', id).executeTakeFirst(),

  insertServicePrice: (db: Executor, v: Insertable<DB['servicePrice']>) =>
    db.insertInto('servicePrice').values(v).returningAll().executeTakeFirstOrThrow(),

  updateServicePrice(db: Executor, id: number, v: Updateable<DB['servicePrice']>) {
    const values = compact(v);
    if (!hasKeys(values)) return pricesRepository.findServicePrice(db, id);
    return db.updateTable('servicePrice').set(values).where('id', '=', id).returningAll().executeTakeFirst();
  },

  // ---------------- Kho giá ----------------
  async repositoryAccess(db: Executor, userId: number) {
    const [roles, departments] = await Promise.all([
      authRepository.listRoles(db, userId),
      authRepository.listDepartments(db, userId),
    ]);
    return { roles: roles.map((r) => r.code), departments: departments.map((d) => d.code) };
  },

  async searchRepository(db: Executor, q: PriceRepositoryQuery, categories: string[] | null) {
    let base = db
      .selectFrom('vPriceRepository as p')
      .leftJoin('marketSegment as ms', 'ms.id', 'p.marketSegmentId')
      .innerJoin('supplier as sup', 'sup.id', 'p.supplierId')
      .leftJoin('priceContract as pc', 'pc.id', 'p.priceContractId')
      .leftJoin('roomType as rt', 'rt.id', 'p.roomTypeId')
      .leftJoin('hotel as h', 'h.id', 'rt.hotelId')
      .leftJoin('vehicleRoute as vr', 'vr.id', 'p.vehicleRouteId')
      .leftJoin('visaService as vs', 'vs.id', 'p.visaServiceId')
      .leftJoin('menuPackage as mp', 'mp.id', 'p.menuPackageId')
      .leftJoin('restaurant as r', 'r.id', 'mp.restaurantId')
      .leftJoin('ticketType as tt', 'tt.id', 'p.ticketTypeId')
      .leftJoin('attraction as a', 'a.id', 'tt.attractionId');
    base = base.where((eb) => eb.or([eb('p.marketSegmentId', 'is', null), eb('ms.disabled', '=', false)]));
    // Cảnh điểm dùng giá công khai/mua trực tiếp; bảng HĐ thử cũ chỉ giữ cho lịch sử.
    base = base.where((eb) =>
      eb.or([
        eb('p.serviceCategory', '!=', 'ATTRACTION'),
        eb.and([
          eb('p.priceContractId', 'is', null),
          eb('p.marketSegmentId', 'is', null),
          eb('p.seasonId', 'is', null),
        ]),
      ]),
    );
    if (categories) base = base.where('p.serviceCategory', 'in', categories);
    if (q.countryId) base = base.where('sup.countryId', '=', q.countryId);
    if (q.search)
      base = base.where((eb) =>
        eb.or([
          eb('p.supplierName', 'ilike', `%${q.search}%`),
          eb(
            sql<string>`coalesce(h.name || ' – ' || rt.name, vr.name, vs.name, r.name || ' – ' || mp.name, a.name || ' – ' || tt.name)`,
            'ilike',
            `%${q.search}%`,
          ),
        ]),
      );
    if (q.serviceCategory) base = base.where('p.serviceCategory', '=', q.serviceCategory);
    if (q.supplierId) base = base.where('p.supplierId', '=', q.supplierId);
    if (q.roomTypeId) base = base.where('p.roomTypeId', '=', q.roomTypeId);
    if (q.date) base = base.where('p.validFrom', '<=', q.date).where('p.validTo', '>=', q.date);
    if (q.marketSegmentId) {
      const segmentId = q.marketSegmentId;
      base = base.where((eb) =>
        eb.or([eb('p.marketSegmentId', '=', segmentId), eb('p.marketSegmentId', 'is', null)]),
      );
    }
    const serviceName = sql<string | null>`coalesce(
      h.name || ' – ' || rt.name, vr.name, vs.name, r.name || ' – ' || mp.name, a.name || ' – ' || tt.name)`;
    const [rows, count] = await Promise.all([
      base
        .selectAll('p')
        .select(serviceName.as('serviceName'))
        .select(['sup.countryId', 'pc.contractNumber', 'pc.validTo as contractValidTo'])
        .orderBy('p.supplierName')
        .orderBy('p.validFrom')
        .orderBy('p.id')
        .limit(q.pageSize)
        .offset(offsetOf(q))
        .execute(),
      base.select((eb) => eb.fn.countAll<number>().as('total')).executeTakeFirstOrThrow(),
    ]);
    return { rows, total: count.total };
  },
};

export type PricesRepository = typeof pricesRepository;
