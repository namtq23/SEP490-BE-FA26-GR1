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

  /**
   * Mọi giá của một NCC, kể cả đã ngừng dùng (lịch sử). Kho giá chỉ giữ giá đang dùng nên không đủ cho
   * màn hồ sơ NCC. Cảnh điểm và visa nhập trực tiếp áp mọi thị trường: bỏ ô phân khúc/phụ lục cũ.
   */
  listBySupplier(db: Executor, supplierId: number) {
    const owner = sql<
      number | null
    >`coalesce(h.supplier_id, vr.supplier_id, vs.supplier_id, r.supplier_id, a.supplier_id)`;
    const serviceName = sql<string | null>`coalesce(
      h.name || ' – ' || rt.name, vr.name, vs.name, r.name || ' – ' || mp.name, a.name || ' – ' || tt.name)`;
    return db
      .selectFrom('servicePrice as p')
      .leftJoin('roomType as rt', 'rt.id', 'p.roomTypeId')
      .leftJoin('hotel as h', 'h.id', 'rt.hotelId')
      .leftJoin('vehicleRoute as vr', 'vr.id', 'p.vehicleRouteId')
      .leftJoin('visaService as vs', 'vs.id', 'p.visaServiceId')
      .leftJoin('menuPackage as mp', 'mp.id', 'p.menuPackageId')
      .leftJoin('restaurant as r', 'r.id', 'mp.restaurantId')
      .leftJoin('ticketType as tt', 'tt.id', 'p.ticketTypeId')
      .leftJoin('attraction as a', 'a.id', 'tt.attractionId')
      .innerJoin('supplier as sup', (join) => join.on('sup.id', '=', supplierId))
      .leftJoin('priceContract as pc', 'pc.id', 'p.priceContractId')
      .leftJoin('season as se', 'se.id', 'p.seasonId')
      .where(owner, '=', supplierId)
      .where((eb) =>
        eb.or([
          eb('sup.serviceCategory', 'not in', ['ATTRACTION', 'VISA']),
          eb.and([eb('p.marketSegmentId', 'is', null), eb('p.contractAddendumId', 'is', null)]),
        ]),
      )
      .selectAll('p')
      .select(serviceName.as('serviceName'))
      .select(['sup.serviceCategory', 'pc.contractNumber', 'se.name as seasonName'])
      .orderBy('p.isActive', 'desc')
      .orderBy('p.validFrom', 'desc')
      .orderBy('p.id', 'desc')
      .execute();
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
    // Ẩn dịch vụ con đã ngưng dùng khỏi Kho giá / chọn giá báo giá mới (vẫn giữ lịch sử ở báo giá cũ).
    base = base.where(
      sql<boolean>`coalesce(rt.is_active, vr.is_active, vs.is_active, mp.is_active, tt.is_active, true)`,
      '=',
      true,
    );
    // Cảnh điểm áp mọi thị trường, có thể gắn HĐ/mùa; ô ma trận thị trường cũ giữ cho lịch sử.
    base = base.where((eb) =>
      eb.or([
        eb('p.serviceCategory', '!=', 'ATTRACTION'),
        eb.and([eb('p.marketSegmentId', 'is', null), eb('p.contractAddendumId', 'is', null)]),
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
    if (q.administrativeAreaId) base = base.where('sup.administrativeAreaId', '=', q.administrativeAreaId);
    if (q.roomTypeId) base = base.where('p.roomTypeId', '=', q.roomTypeId);
    if (q.ids) base = base.where('p.id', 'in', q.ids);
    if (q.serviceItemIds) {
      const items = q.serviceItemIds;
      const column = {
        ACCOMMODATION: 'p.roomTypeId',
        TRANSPORT: 'p.vehicleRouteId',
        VISA: 'p.visaServiceId',
        DINING: 'p.menuPackageId',
        ATTRACTION: 'p.ticketTypeId',
      } as const;
      const categories = (Object.keys(column) as (keyof typeof column)[]).filter((c) =>
        items.some((i) => i.category === c),
      );
      base = base.where((eb) =>
        eb.or(
          categories.map((c) =>
            eb(
              column[c],
              'in',
              items.filter((i) => i.category === c).map((i) => i.id),
            ),
          ),
        ),
      );
    }
    if (q.date) base = base.where('p.validFrom', '<=', q.date).where('p.validTo', '>=', q.date);
    if (q.marketSegmentId) {
      const segmentId = q.marketSegmentId;
      base = base.where((eb) =>
        eb.or([eb('p.marketSegmentId', '=', segmentId), eb('p.marketSegmentId', 'is', null)]),
      );
    }
    // Hạng sao KS: khớp số sao + hạng tương đương (KS chưa ghi hạng = STANDARD), như sheetRulesRepository.hotelStarTierIds.
    if (q.starTierIds?.length) {
      const tierIds = q.starTierIds;
      base = base.where((eb) =>
        eb.exists(
          eb
            .selectFrom('starTier as st')
            .select('st.id')
            .whereRef('st.stars', '=', 'h.starRating')
            .where(sql<boolean>`st.equivalent_tier = coalesce(h.equivalent_tier, 'STANDARD')`)
            .where('st.id', 'in', tierIds),
        ),
      );
    }
    const serviceName = sql<string | null>`coalesce(
      h.name || ' – ' || rt.name, vr.name, vs.name, r.name || ' – ' || mp.name, a.name || ' – ' || tt.name)`;
    const starTierId = sql<number | null>`(select st.id from bbk_travel.star_tier st
      where st.stars = h.star_rating and st.equivalent_tier = coalesce(h.equivalent_tier, 'STANDARD') limit 1)`;
    // Nội dung menu trống thì ghép tên món trong menu_items.
    const menuContent = sql<string | null>`coalesce(nullif(btrim(mp.menu_content), ''),
      (select string_agg(m ->> 'name', ', ') from jsonb_array_elements(
        case when jsonb_typeof(mp.menu_items -> 'items') = 'array' then mp.menu_items -> 'items' else '[]'::jsonb end) m))`;
    const [rows, count] = await Promise.all([
      base
        // UC-K03: bảng giá đã duyệt cùng HĐ × phụ lục × mùa — ưu tiên bản có hiệu lực từ trước ngày giá.
        .leftJoinLateral(
          (eb) =>
            eb
              .selectFrom('priceSheet as ps')
              .select(['ps.id', 'ps.version'])
              .whereRef('ps.supplierId', '=', 'p.supplierId')
              .whereRef('ps.priceContractId', '=', 'p.priceContractId')
              .whereRef('ps.seasonId', '=', 'p.seasonId')
              .where(sql<boolean>`ps.contract_addendum_id is not distinct from p.contract_addendum_id`)
              .where('ps.status', 'in', ['APPROVED', 'EXPIRED'])
              .orderBy(sql`(ps.effective_from is null or ps.effective_from <= p.valid_from)`, 'desc')
              .orderBy('ps.version', 'desc')
              .limit(1)
              .as('sheet'),
          (join) => join.onTrue(),
        )
        .selectAll('p')
        .select(['sheet.id as priceSheetId', 'sheet.version as sheetVersion'])
        .select(serviceName.as('serviceName'))
        .select(starTierId.as('starTierId'))
        // Suất ăn: bữa · khách tối thiểu · nội dung menu (như tab Dịch vụ của NCC nhà hàng).
        .select(menuContent.as('menuContent'))
        .select('mp.mealType as menuMealType')
        .select(
          sql<number | null>`coalesce(mp.minimum_guests, case when jsonb_typeof(mp.menu_items -> 'minPax') = 'number'
            then (mp.menu_items ->> 'minPax')::int end)`.as('menuMinimumGuests'),
        )
        .select([
          'sup.countryId',
          'sup.vehicleRegionId',
          'pc.contractNumber',
          'pc.validTo as contractValidTo',
        ])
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
