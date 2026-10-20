import { sql, type Insertable, type Updateable } from 'kysely';
import type { DB, Executor } from '../../db/database.js';
import { offsetOf } from '../../shared/http/pagination.js';
import { compact, hasKeys } from '../../shared/object.js';
import type { PriceSheetCellPatch, PriceSheetListQuery, PriceSheetServiceTypeSchema } from './price-sheets.schemas.js';
import type { z } from '../../docs/zod.js';

export type PriceSheetServiceType = z.output<typeof PriceSheetServiceTypeSchema>;

const n = (v: unknown) => Number(v ?? 0);

/** Hiển thị 'EXPIRED' khi APPROVED nhưng hết hiệu lực — không đổi cột lưu (xem withEffectiveStatus FE). */
export const effectiveStatusOf = (alias: string) =>
  sql<'DRAFT' | 'PENDING' | 'APPROVED' | 'RETURNED' | 'EXPIRED'>`CASE
    WHEN ${sql.ref(`${alias}.status`)} = 'APPROVED'
     AND ${sql.ref(`${alias}.effective_to`)} IS NOT NULL
     AND ${sql.ref(`${alias}.effective_to`)} < CURRENT_DATE
    THEN 'EXPIRED' ELSE ${sql.ref(`${alias}.status`)} END`;

export const contractStatusOf = (alias: string) =>
  sql<'UPCOMING' | 'ACTIVE' | 'EXPIRING' | 'EXPIRED'>`CASE
    WHEN ${sql.ref(`${alias}.valid_from`)} > CURRENT_DATE THEN 'UPCOMING'
    WHEN ${sql.ref(`${alias}.valid_to`)} < CURRENT_DATE THEN 'EXPIRED'
    WHEN ${sql.ref(`${alias}.valid_to`)} - CURRENT_DATE <= 30 THEN 'EXPIRING'
    ELSE 'ACTIVE' END`;

/** Cột FK dịch vụ tương ứng với mỗi loại bảng giá (schema polymorphic giống service_price). */
export const refColumnOf = (serviceType: PriceSheetServiceType) =>
  ({
    hotel: 'roomTypeId',
    vehicle: 'vehicleRouteId',
    restaurant: 'menuPackageId',
    attraction: 'ticketTypeId',
    visa: 'visaServiceId',
  })[serviceType] as 'roomTypeId' | 'vehicleRouteId' | 'menuPackageId' | 'ticketTypeId' | 'visaServiceId';

/** pricing_unit khi materialize vào service_price (xem db/demo/02_seed_demo.sql). */
export const pricingUnitOf = (serviceType: PriceSheetServiceType) =>
  ({ hotel: 'ROOM', vehicle: 'PACKAGE', restaurant: 'PERSON', attraction: 'PERSON', visa: 'PERSON' })[
    serviceType
  ];

/** Loại NCC (serviceCategory) -> loại bảng giá; BE chưa có cột active/sortOrder/code cho mục dịch vụ lẻ. */
export const serviceTypeOfCategory = (category: string): PriceSheetServiceType =>
  ({
    ACCOMMODATION: 'hotel',
    TRANSPORT: 'vehicle',
    DINING: 'restaurant',
    ATTRACTION: 'attraction',
    VISA: 'visa',
  })[category] as PriceSheetServiceType;

export const priceSheetsRepository = {
  findPriceSheet: (db: Executor, id: number) =>
    db.selectFrom('priceSheet').selectAll().where('id', '=', id).executeTakeFirst(),

  findPriceSheetDetail: (db: Executor, id: number) =>
    db
      .selectFrom('priceSheet as ps')
      .innerJoin('supplier as sup', 'sup.id', 'ps.supplierId')
      .innerJoin('priceContract as pc', 'pc.id', 'ps.priceContractId')
      .innerJoin('season as se', 'se.id', 'ps.seasonId')
      .selectAll('ps')
      .select([
        effectiveStatusOf('ps').as('effectiveStatus'),
        'sup.code as supplierCode',
        'sup.name as supplierName',
        'pc.contractNumber as contractCode',
        'pc.validFrom as contractValidFrom',
        'pc.validTo as contractValidTo',
        contractStatusOf('pc').as('contractStatus'),
        'se.code as seasonCode',
        'se.name as seasonName',
        'se.startDate as seasonStartDate',
        'se.endDate as seasonEndDate',
      ])
      .where('ps.id', '=', id)
      .executeTakeFirst(),

  async listPriceSheets(db: Executor, q: PriceSheetListQuery) {
    const status = effectiveStatusOf('ps');
    let base = db
      .selectFrom('priceSheet as ps')
      .innerJoin('supplier as sup', 'sup.id', 'ps.supplierId')
      .innerJoin('priceContract as pc', 'pc.id', 'ps.priceContractId')
      .innerJoin('season as se', 'se.id', 'ps.seasonId');
    if (q.serviceType) base = base.where('ps.serviceType', '=', q.serviceType);
    if (q.seasonId) base = base.where('ps.seasonId', '=', q.seasonId);
    if (q.supplierId) base = base.where('ps.supplierId', '=', q.supplierId);
    if (q.search) base = base.where('sup.name', 'ilike', `%${q.search}%`);
    if (q.status) base = base.where(status, '=', q.status);

    const [rows, count] = await Promise.all([
      base
        .selectAll('ps')
        .select([
          status.as('effectiveStatus'),
          'sup.code as supplierCode',
          'sup.name as supplierName',
          'sup.countryId as supplierCountryId',
          'pc.contractNumber as contractCode',
          contractStatusOf('pc').as('contractStatus'),
          'se.name as seasonName',
        ])
        .select((eb) =>
          eb
            .selectFrom('priceSheetCell as c')
            .whereRef('c.priceSheetId', '=', 'ps.id')
            .where((w) => w.or([w('c.offerPrice', '>', 0), w('c.commonPrice', '>', 0)]))
            .select(eb.fn.countAll<number>().as('n'))
            .as('filled'),
        )
        .orderBy('ps.updatedAt', 'desc')
        .orderBy('ps.id', 'desc')
        .limit(q.pageSize)
        .offset(offsetOf(q))
        .execute(),
      base.select((eb) => eb.fn.countAll<number>().as('total')).executeTakeFirstOrThrow(),
    ]);
    return { rows: rows.map((r) => ({ ...r, filled: n(r.filled) })), total: n(count.total) };
  },

  insertPriceSheet: (db: Executor, v: Insertable<DB['priceSheet']>) =>
    db.insertInto('priceSheet').values(v).returningAll().executeTakeFirstOrThrow(),

  updatePriceSheet(db: Executor, id: number, v: Updateable<DB['priceSheet']>) {
    const values = compact(v);
    if (!hasKeys(values)) return priceSheetsRepository.findPriceSheet(db, id);
    return db.updateTable('priceSheet').set(values).where('id', '=', id).returningAll().executeTakeFirst();
  },

  /** HĐ+mùa đã có bảng giá chưa hết hạn (DRAFT/PENDING/APPROVED/RETURNED, không tính EXPIRED hiệu lực lẫn thật). */
  async findActiveSheetFor(db: Executor, contractId: number, seasonId: number) {
    const rows = await db
      .selectFrom('priceSheet as ps')
      .selectAll('ps')
      .select(effectiveStatusOf('ps').as('effectiveStatus'))
      .where('ps.priceContractId', '=', contractId)
      .where('ps.seasonId', '=', seasonId)
      .execute();
    return rows.find((r) => r.effectiveStatus !== 'EXPIRED');
  },

  /** Các bảng giá APPROVED khác cùng HĐ+mùa (để chuyển EXPIRED khi duyệt bản mới). */
  otherApprovedSheets: (db: Executor, contractId: number, seasonId: number, excludeId: number) =>
    db
      .selectFrom('priceSheet')
      .select(['id'])
      .where('priceContractId', '=', contractId)
      .where('seasonId', '=', seasonId)
      .where('status', '=', 'APPROVED')
      .where('id', '<>', excludeId)
      .execute(),

  // ---------------- Mục dịch vụ của NCC (không có cột active/sortOrder/code thật — BE tự suy ra) ----------------
  async countServiceItems(db: Executor, serviceType: PriceSheetServiceType, supplierId: number) {
    const row = await priceSheetsRepository.itemsBase(db, serviceType, supplierId)
      .select((eb) => eb.fn.countAll<number>().as('n'))
      .executeTakeFirstOrThrow();
    return n(row.n);
  },

  itemsBase(db: Executor, serviceType: PriceSheetServiceType, supplierId: number) {
    switch (serviceType) {
      case 'hotel':
        return db
          .selectFrom('roomType as i')
          .innerJoin('hotel as h', 'h.id', 'i.hotelId')
          .where('h.supplierId', '=', supplierId);
      case 'vehicle':
        return db.selectFrom('vehicleRoute as i').where('i.supplierId', '=', supplierId);
      case 'restaurant':
        return db
          .selectFrom('menuPackage as i')
          .innerJoin('restaurant as r', 'r.id', 'i.restaurantId')
          .where('r.supplierId', '=', supplierId);
      case 'attraction':
        return db
          .selectFrom('ticketType as i')
          .innerJoin('attraction as a', 'a.id', 'i.attractionId')
          .where('a.supplierId', '=', supplierId);
      case 'visa':
        return db.selectFrom('visaService as i').where('i.supplierId', '=', supplierId);
    }
  },

  async listServiceItems(db: Executor, serviceType: PriceSheetServiceType, supplierId: number) {
    switch (serviceType) {
      case 'hotel':
        return db
          .selectFrom('roomType as i')
          .innerJoin('hotel as h', 'h.id', 'i.hotelId')
          .where('h.supplierId', '=', supplierId)
          .select(['i.id', 'i.name', 'i.bedType', 'i.isRoh', 'i.maxOccupancy'])
          .orderBy('i.id')
          .execute();
      case 'vehicle':
        return db
          .selectFrom('vehicleRoute as i')
          .where('i.supplierId', '=', supplierId)
          .select(['i.id', 'i.name', 'i.origin', 'i.destination', 'i.distanceKm', 'i.standardHours'])
          .orderBy('i.id')
          .execute();
      case 'restaurant':
        return db
          .selectFrom('menuPackage as i')
          .innerJoin('restaurant as r', 'r.id', 'i.restaurantId')
          .where('r.supplierId', '=', supplierId)
          .select(['i.id', 'i.name', 'i.mealType', 'i.menuContent', 'i.minimumGuests'])
          .orderBy('i.id')
          .execute();
      case 'attraction':
        return db
          .selectFrom('ticketType as i')
          .innerJoin('attraction as a', 'a.id', 'i.attractionId')
          .where('a.supplierId', '=', supplierId)
          .select(['i.id', 'i.name', 'i.visitorCategory', 'i.eligibilityConditions'])
          .orderBy('i.id')
          .execute();
      case 'visa':
        return db
          .selectFrom('visaService as i')
          .where('i.supplierId', '=', supplierId)
          .select([
            'i.id',
            'i.name',
            'i.country',
            'i.processingDays',
            'i.serviceLevel',
            'i.serviceLocation',
            'i.visaTypeId',
          ])
          .orderBy('i.id')
          .execute();
    }
  },

  listSegments: (db: Executor) =>
    db.selectFrom('marketSegment').select(['id', 'code', 'name', 'sortOrder']).orderBy('sortOrder').orderBy('id').execute(),

  /** Tên người liên quan (tạo/gửi/duyệt/trả, lịch sử) — không cần quyền user.admin. */
  findUserNames: (db: Executor, ids: number[]) =>
    ids.length === 0
      ? Promise.resolve([])
      : db
          .selectFrom('appUser')
          .select(['id', 'firstName', 'middleName', 'lastName'])
          .where('id', 'in', ids)
          .execute(),

  // ---------------- Ô giá ----------------
  listCells: (db: Executor, priceSheetId: number) =>
    db.selectFrom('priceSheetCell').selectAll().where('priceSheetId', '=', priceSheetId).execute(),

  async upsertCell(trx: Executor, priceSheetId: number, serviceType: PriceSheetServiceType, patch: PriceSheetCellPatch) {
    const refCol = refColumnOf(serviceType);
    const refValue = patch.serviceItemId;

    const existing = await trx
      .selectFrom('priceSheetCell')
      .selectAll()
      .where('priceSheetId', '=', priceSheetId)
      .where('marketSegmentId', '=', patch.marketSegmentId)
      .where('serviceItemId', '=', refValue)
      .executeTakeFirst();

    const priceFields = compact({
      commonPrice: patch.commonPrice,
      offerPrice: patch.offerPrice,
      singleSupplement: patch.singleSupplement,
      focPaidQuantity: patch.focPaidQuantity,
      focFreeQuantity: patch.focFreeQuantity,
      extraKmPrice: patch.extraKmPrice,
      note: patch.note,
    });

    if (existing) {
      if (!hasKeys(priceFields)) return existing;
      return trx
        .updateTable('priceSheetCell')
        .set({ ...priceFields, updatedAt: new Date() })
        .where('id', '=', existing.id)
        .returningAll()
        .executeTakeFirstOrThrow();
    }
    return trx
      .insertInto('priceSheetCell')
      .values({
        priceSheetId,
        marketSegmentId: patch.marketSegmentId,
        vehicleTypeId: patch.vehicleTypeId ?? null,
        commonPrice: patch.commonPrice ?? null,
        offerPrice: patch.offerPrice ?? null,
        singleSupplement: patch.singleSupplement ?? null,
        focPaidQuantity: patch.focPaidQuantity ?? null,
        focFreeQuantity: patch.focFreeQuantity ?? null,
        extraKmPrice: patch.extraKmPrice ?? null,
        note: patch.note ?? null,
        [refCol]: refValue,
      })
      .returningAll()
      .executeTakeFirstOrThrow();
  },

  copyCells: async (trx: Executor, fromSheetId: number, toSheetId: number) => {
    const cells = await priceSheetsRepository.listCells(trx, fromSheetId);
    if (cells.length === 0) return;
    await trx
      .insertInto('priceSheetCell')
      .values(
        cells.map((c) => ({
          priceSheetId: toSheetId,
          marketSegmentId: c.marketSegmentId,
          roomTypeId: c.roomTypeId,
          vehicleRouteId: c.vehicleRouteId,
          vehicleTypeId: c.vehicleTypeId,
          visaServiceId: c.visaServiceId,
          menuPackageId: c.menuPackageId,
          ticketTypeId: c.ticketTypeId,
          commonPrice: c.commonPrice,
          offerPrice: c.offerPrice,
          singleSupplement: c.singleSupplement,
          focPaidQuantity: c.focPaidQuantity,
          focFreeQuantity: c.focFreeQuantity,
          extraKmPrice: c.extraKmPrice,
          note: c.note,
        })),
      )
      .execute();
  },

  // ---------------- Lịch sử duyệt ----------------
  insertHistory: (db: Executor, v: Insertable<DB['priceSheetApprovalHistory']>) =>
    db.insertInto('priceSheetApprovalHistory').values(v).returningAll().executeTakeFirstOrThrow(),

  listHistory: (db: Executor, priceSheetId: number) =>
    db
      .selectFrom('priceSheetApprovalHistory')
      .selectAll()
      .where('priceSheetId', '=', priceSheetId)
      .orderBy('at', 'desc')
      .orderBy('id', 'desc')
      .execute(),

  // ---------------- Bảng giá mùa trước / nguồn sao chép ----------------
  previousSheet: (db: Executor, supplierId: number, excludeId: number, currentSeasonStartDate: string) =>
    db
      .selectFrom('priceSheet as ps')
      .innerJoin('season as se', 'se.id', 'ps.seasonId')
      .selectAll('ps')
      .select(effectiveStatusOf('ps').as('effectiveStatus'))
      .where('ps.supplierId', '=', supplierId)
      .where('ps.id', '<>', excludeId)
      .where(effectiveStatusOf('ps'), 'in', ['APPROVED', 'EXPIRED'])
      .where('se.endDate', '<', currentSeasonStartDate)
      .orderBy('se.endDate', 'desc')
      .orderBy('ps.version', 'desc')
      .limit(1)
      .executeTakeFirst(),

  async listCopySources(db: Executor, supplierId: number, excludeId: number) {
    const rows = await db
      .selectFrom('priceSheet as ps')
      .innerJoin('season as se', 'se.id', 'ps.seasonId')
      .select([
        'ps.id as sheetId',
        'ps.seasonId',
        'se.name as seasonName',
        'ps.version',
        effectiveStatusOf('ps').as('status'),
      ])
      .select((eb) =>
        eb
          .selectFrom('priceSheetCell as c')
          .whereRef('c.priceSheetId', '=', 'ps.id')
          .select(eb.fn.countAll<number>().as('n'))
          .as('cellCount'),
      )
      .where('ps.supplierId', '=', supplierId)
      .where('ps.id', '<>', excludeId)
      .where('ps.status', '<>', 'DRAFT')
      .orderBy('se.endDate', 'desc')
      .orderBy('ps.version', 'desc')
      .execute();
    return rows.map((r) => ({ ...r, cellCount: n(r.cellCount) }));
  },
};

export type PriceSheetsRepository = typeof priceSheetsRepository;
