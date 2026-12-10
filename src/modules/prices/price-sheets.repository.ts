import { sql, type Insertable, type Updateable } from 'kysely';
import type { DB, Executor } from '../../db/database.js';
import { offsetOf } from '../../shared/http/pagination.js';
import { compact, hasKeys } from '../../shared/object.js';
import type {
  PriceSheetCellPatch,
  PriceSheetListQuery,
  PriceSheetServiceTypeSchema,
} from './price-sheets.schemas.js';
import type { z } from '../../docs/zod.js';
import { parseMenuItems } from '../dining/menu-items.js';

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

/**
 * Bảng giá nhà hàng không có chiều phân khúc thị trường: một suất ăn (Set 10USD, Set 15USD) chỉ có
 * MỘT giá/pax, khác biệt nằm ở chính suất ăn. Ô của nó vì thế để `market_segment_id` NULL — nghĩa
 * "áp mọi thị trường" mà giá vé/visa đã dùng (migration 0017).
 */
/**
 * Ô giá `c` (alias bắt buộc) thuộc mục dịch vụ đang bán. Ô của mục đã ngừng bán (is_active = false) giữ lại cho
 * lịch sử nhưng không tính vào tiến độ "đã nhập", khớp tổng số ô chỉ đếm mục đang bán (itemsBase).
 */
export const cellItemActive = sql<boolean>`coalesce(
  (select is_active from bbk_travel.room_type where id = c.room_type_id),
  (select is_active from bbk_travel.vehicle_route where id = c.vehicle_route_id),
  (select is_active from bbk_travel.menu_package where id = c.menu_package_id),
  (select is_active from bbk_travel.ticket_type where id = c.ticket_type_id),
  (select is_active from bbk_travel.visa_service where id = c.visa_service_id),
  true)`;

export const usesMarketSegments = (serviceType: PriceSheetServiceType) => serviceType !== 'restaurant';

/** pricing_unit khi materialize vào service_price (xem db/demo/02_seed_demo.sql). */
export const pricingUnitOf = (serviceType: PriceSheetServiceType) =>
  ({ hotel: 'ROOM', vehicle: 'PACKAGE', restaurant: 'PERSON', attraction: 'PERSON', visa: 'PERSON' })[
    serviceType
  ];

/** Loại NCC (serviceCategory) -> loại bảng giá. */
export const serviceTypeOfCategory = (category: string): PriceSheetServiceType =>
  ({
    ACCOMMODATION: 'hotel',
    TRANSPORT: 'vehicle',
    DINING: 'restaurant',
    ATTRACTION: 'attraction',
    VISA: 'visa',
  })[category] as PriceSheetServiceType;

/**
 * FE coi NCC lưu trú = 1 khách sạn, luôn dùng khách sạn đầu (sắp theo tên, xem hotel.api.ts#firstHotel
 * và accommodation.repository.ts#listHotels của FE/BE). BE/DB cho phép N khách sạn/NCC — nếu không giới
 * hạn về đúng khách sạn này thì `progress.total` tính luôn cả hạng phòng của khách sạn khác, trong khi
 * FE chỉ hiện (và cho điền giá) hạng phòng của khách sạn đầu → không bao giờ gửi duyệt được.
 */
const firstHotelId = (db: Executor, supplierId: number) =>
  db
    .selectFrom('hotel as fh')
    .select('fh.id')
    .where('fh.supplierId', '=', supplierId)
    .orderBy('fh.name')
    .orderBy('fh.id')
    .limit(1);

export const priceSheetsRepository = {
  updateContractDocument: (db: Executor, contractId: number, documentUrl: string | null) =>
    db.updateTable('priceContract').set({ documentUrl }).where('id', '=', contractId).execute(),
  findPriceSheet: (db: Executor, id: number) =>
    db.selectFrom('priceSheet').selectAll().where('id', '=', id).executeTakeFirst(),

  /** HĐ của bảng giá: NCC + khoảng hiệu lực (kiểm tra khi tạo, gửi duyệt và duyệt). */
  findContractRange: (db: Executor, contractId: number) =>
    db
      .selectFrom('priceContract')
      .select(['id', 'supplierId', 'validFrom', 'validTo', 'negotiating'])
      .where('id', '=', contractId)
      .executeTakeFirst(),

  /** Mùa của bảng giá — khoảng hiệu lực giao với HĐ khi duyệt. */
  findSeasonRange: (db: Executor, seasonId: number) =>
    db
      .selectFrom('season')
      .select(['id', 'startDate', 'endDate'])
      .where('id', '=', seasonId)
      .executeTakeFirst(),

  /** serviceCategory của NCC → loại bảng giá khi tạo mới. */
  findSupplierCategory: (db: Executor, supplierId: number) =>
    db
      .selectFrom('supplier')
      .select(['id', 'serviceCategory'])
      .where('id', '=', supplierId)
      .executeTakeFirst(),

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

  listPriceSheets: (db: Executor, q: PriceSheetListQuery) => listSheets(db, q),
  listPriceSheetsForTypes: (db: Executor, q: PriceSheetListQuery, types: PriceSheetServiceType[]) =>
    listSheets(db, q, types),

  insertPriceSheet: (db: Executor, v: Insertable<DB['priceSheet']>) =>
    db.insertInto('priceSheet').values(v).returningAll().executeTakeFirstOrThrow(),

  updatePriceSheet(db: Executor, id: number, v: Updateable<DB['priceSheet']>) {
    const values = compact(v);
    if (!hasKeys(values)) return priceSheetsRepository.findPriceSheet(db, id);
    return db.updateTable('priceSheet').set(values).where('id', '=', id).returningAll().executeTakeFirst();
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

  // ---------------- Mục dịch vụ của NCC: chỉ mục đang bán (is_active) — mục ngừng bán không phải nhập giá ----------------
  async countServiceItems(db: Executor, serviceType: PriceSheetServiceType, supplierId: number) {
    const row = await priceSheetsRepository
      .itemsBase(db, serviceType, supplierId)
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
          .where('h.supplierId', '=', supplierId)
          .where('h.id', '=', firstHotelId(db, supplierId))
          .where('i.isActive', '=', true);
      case 'vehicle':
        return db
          .selectFrom('vehicleRoute as i')
          .where('i.supplierId', '=', supplierId)
          .where('i.isActive', '=', true);
      case 'restaurant':
        return db
          .selectFrom('menuPackage as i')
          .innerJoin('restaurant as r', 'r.id', 'i.restaurantId')
          .where('r.supplierId', '=', supplierId)
          .where('i.isActive', '=', true);
      case 'attraction':
        return db
          .selectFrom('ticketType as i')
          .innerJoin('attraction as a', 'a.id', 'i.attractionId')
          .where('a.supplierId', '=', supplierId)
          .where('i.isActive', '=', true);
      case 'visa':
        return db
          .selectFrom('visaService as i')
          .where('i.supplierId', '=', supplierId)
          .where('i.isActive', '=', true);
    }
  },

  async listServiceItems(db: Executor, serviceType: PriceSheetServiceType, supplierId: number) {
    switch (serviceType) {
      case 'hotel':
        return db
          .selectFrom('roomType as i')
          .innerJoin('hotel as h', 'h.id', 'i.hotelId')
          .where('h.supplierId', '=', supplierId)
          .where('h.id', '=', firstHotelId(db, supplierId))
          .where('i.isActive', '=', true)
          .select(['i.id', 'i.name', 'i.bedType', 'i.isRoh', 'i.maxOccupancy'])
          .orderBy('i.id')
          .execute();
      case 'vehicle':
        return db
          .selectFrom('vehicleRoute as i')
          .where('i.supplierId', '=', supplierId)
          .where('i.isActive', '=', true)
          .select(['i.id', 'i.name', 'i.origin', 'i.destination', 'i.distanceKm', 'i.standardHours'])
          .orderBy('i.id')
          .execute();
      case 'restaurant': {
        const menus = await db
          .selectFrom('menuPackage as i')
          .innerJoin('restaurant as r', 'r.id', 'i.restaurantId')
          .where('r.supplierId', '=', supplierId)
          .where('i.isActive', '=', true)
          .select(['i.id', 'i.name', 'i.mealType', 'i.menuContent', 'i.minimumGuests', 'i.menuItems'])
          .orderBy('i.id')
          .execute();
        // Cột jsonb chỉ có type Json: validate lại, suất ăn sai hình trả null (xem dining/menu-items.ts).
        return menus.map((m) => ({ ...m, menuItems: parseMenuItems(m.menuItems) }));
      }
      case 'attraction':
        return db
          .selectFrom('ticketType as i')
          .innerJoin('attraction as a', 'a.id', 'i.attractionId')
          .where('a.supplierId', '=', supplierId)
          .where('i.isActive', '=', true)
          .select(['i.id', 'i.name', 'i.visitorCategory', 'i.eligibilityConditions'])
          .orderBy('i.id')
          .execute();
      case 'visa':
        return db
          .selectFrom('visaService as i')
          .where('i.supplierId', '=', supplierId)
          .where('i.isActive', '=', true)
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
    db
      .selectFrom('marketSegment')
      .where('disabled', '=', false)
      .select(['id', 'code', 'name', 'sortOrder'])
      .orderBy('sortOrder')
      .orderBy('id')
      .execute(),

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
  /**
   * Ô nhà hàng có `marketSegmentId` NULL ("áp mọi thị trường", migration 0017) nên phải LEFT JOIN:
   * inner join sẽ lọc sạch chúng và bảng giá nhà hàng hiện ra trống.
   */
  listCells: (db: Executor, priceSheetId: number) =>
    db
      .selectFrom('priceSheetCell as c')
      .leftJoin('marketSegment as ms', 'ms.id', 'c.marketSegmentId')
      .where((eb) => eb.or([eb('c.marketSegmentId', 'is', null), eb('ms.disabled', '=', false)]))
      .selectAll('c')
      .where('c.priceSheetId', '=', priceSheetId)
      .execute(),

  async upsertCell(
    trx: Executor,
    priceSheetId: number,
    serviceType: PriceSheetServiceType,
    patch: PriceSheetCellPatch,
  ) {
    const refCol = refColumnOf(serviceType);
    const refValue = patch.serviceItemId;

    const existing = await trx
      .selectFrom('priceSheetCell')
      .selectAll()
      .where('priceSheetId', '=', priceSheetId)
      // Nhà hàng không có chiều phân khúc: ô của suất ăn luôn NULL, mà `= NULL` không bao giờ khớp.
      .$if(patch.marketSegmentId == null, (qb) => qb.where('marketSegmentId', 'is', null))
      .$if(patch.marketSegmentId != null, (qb) =>
        qb.where('marketSegmentId', '=', patch.marketSegmentId as number),
      )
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
      // Bảng giá xe: đổi loại xe của ô (chọn ở đầu hàng tuyến); các loại khác không gửi trường này.
      vehicleTypeId: patch.vehicleTypeId,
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
        marketSegmentId: patch.marketSegmentId ?? null,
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
      .innerJoin('priceContract as pc', 'pc.id', 'ps.priceContractId')
      // Bảng giá của phụ lục offer: lấy thêm số + version phụ lục để biết đang so sánh đợt chào nào.
      .leftJoin('contractAddendum as ad', 'ad.id', 'ps.contractAddendumId')
      .select([
        'ps.id as sheetId',
        'ps.seasonId',
        'se.name as seasonName',
        'ps.priceContractId as contractId',
        'pc.contractNumber as contractCode',
        'ad.addendumNumber',
        'ad.version as addendumVersion',
        'ps.version',
        effectiveStatusOf('ps').as('status'),
      ])
      .select((eb) =>
        eb
          .selectFrom('priceSheetCell as c')
          .leftJoin('marketSegment as segment', 'segment.id', 'c.marketSegmentId')
          // Ô nhà hàng để segment NULL (áp mọi thị trường) — inner join sẽ đếm thiếu chúng.
          .where((w) => w.or([w('c.marketSegmentId', 'is', null), w('segment.disabled', '=', false)]))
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
    return rows.map(({ addendumNumber, addendumVersion, ...r }) => ({
      ...r,
      cellCount: n(r.cellCount),
      addendumLabel: addendumNumber ? `${addendumNumber} · v${addendumVersion}` : null,
    }));
  },

  /** Loại HĐ/phụ lục trong danh mục — kiểm phụ lục đúng là loại phụ lục trước khi gắn bảng giá. */
  findContractKindByCode: (db: Executor, code: string) =>
    db
      .selectFrom('contractKind')
      .select(['code', 'name', 'isAddendum', 'disabled'])
      .where('code', '=', code)
      .executeTakeFirst(),

  /** Phụ lục của HĐ (kiểm khi tạo bảng giá cho phụ lục offer). */
  findAddendumOfContract: (db: Executor, addendumId: number, contractId: number) =>
    db
      .selectFrom('contractAddendum')
      .select(['id', 'addendumNumber', 'kind', 'version', 'validFrom', 'validTo'])
      .where('id', '=', addendumId)
      .where('priceContractId', '=', contractId)
      .executeTakeFirst(),

  /**
   * Bảng giá của cùng (HĐ, phụ lục, mùa) chưa hết hạn. Phụ lục khác nhau được phép có bảng giá riêng
   * cho cùng một mùa — đó chính là nhiều đợt offer của một HĐ nguyên tắc.
   */
  async findActiveSheetForScope(
    db: Executor,
    contractId: number,
    addendumId: number | null,
    seasonId: number,
  ) {
    let q = db
      .selectFrom('priceSheet as ps')
      .selectAll('ps')
      .select(effectiveStatusOf('ps').as('effectiveStatus'))
      .where('ps.priceContractId', '=', contractId)
      .where('ps.seasonId', '=', seasonId);
    q =
      addendumId === null
        ? q.where('ps.contractAddendumId', 'is', null)
        : q.where('ps.contractAddendumId', '=', addendumId);
    const rows = await q.execute();
    return rows.find((r) => r.effectiveStatus !== 'EXPIRED');
  },

  /**
   * Các bảng giá của mọi phụ lục cùng một HĐ nguyên tắc — nguồn so sánh giữa các đợt offer
   * (phụ lục mới nhất trước, cùng phụ lục thì version bảng giá mới nhất trước).
   */
  async listAddendumSheets(db: Executor, contractId: number) {
    const rows = await db
      .selectFrom('priceSheet as ps')
      .innerJoin('contractAddendum as ad', 'ad.id', 'ps.contractAddendumId')
      .innerJoin('season as se', 'se.id', 'ps.seasonId')
      .select([
        'ps.id as sheetId',
        'ps.seasonId',
        'se.name as seasonName',
        'ps.version',
        'ad.id as addendumId',
        'ad.addendumNumber',
        'ad.kind as addendumKind',
        'ad.version as addendumVersion',
        'ad.validFrom',
        'ad.validTo',
        effectiveStatusOf('ps').as('status'),
      ])
      .select((eb) =>
        eb
          .selectFrom('priceSheetCell as c')
          .leftJoin('marketSegment as segment', 'segment.id', 'c.marketSegmentId')
          // Ô nhà hàng để segment NULL (áp mọi thị trường) — inner join sẽ đếm thiếu chúng.
          .where((w) => w.or([w('c.marketSegmentId', 'is', null), w('segment.disabled', '=', false)]))
          .whereRef('c.priceSheetId', '=', 'ps.id')
          .select(eb.fn.countAll<number>().as('n'))
          .as('cellCount'),
      )
      .where('ps.priceContractId', '=', contractId)
      .orderBy('ad.version', 'desc')
      .orderBy('ps.version', 'desc')
      .execute();
    return rows.map((r) => ({ ...r, cellCount: n(r.cellCount) }));
  },
};

export type PriceSheetsRepository = typeof priceSheetsRepository;

async function listSheets(db: Executor, q: PriceSheetListQuery, types?: PriceSheetServiceType[]) {
  const status = effectiveStatusOf('ps');
  let base = db
    .selectFrom('priceSheet as ps')
    .innerJoin('supplier as sup', 'sup.id', 'ps.supplierId')
    .innerJoin('priceContract as pc', 'pc.id', 'ps.priceContractId')
    .leftJoin('contractAddendum as ad', 'ad.id', 'ps.contractAddendumId')
    .innerJoin('season as se', 'se.id', 'ps.seasonId');
  if (types)
    base = types.length ? base.where('ps.serviceType', 'in', types) : base.where(sql<boolean>`false`);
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
        'ad.addendumNumber',
        'ad.version as addendumVersion',
        'se.name as seasonName',
      ])
      .select((eb) =>
        eb
          .selectFrom('priceSheetCell as c')
          .leftJoin('marketSegment as segment', 'segment.id', 'c.marketSegmentId')
          // Ô nhà hàng để segment NULL (áp mọi thị trường) — inner join sẽ đếm thiếu chúng.
          .where((w) => w.or([w('c.marketSegmentId', 'is', null), w('segment.disabled', '=', false)]))
          .whereRef('c.priceSheetId', '=', 'ps.id')
          .where((w) => w.or([w('c.offerPrice', '>', 0), w('c.commonPrice', '>', 0)]))
          .where(cellItemActive, '=', true)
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
}
