import { sql, type Insertable } from 'kysely';
import type { DB, Executor } from '../../db/database.js';

/** Truy vấn ngữ cảnh cho engine áp quy tắc giá (docs/specs/spec-be-rul/SPEC.md §6.3). */
export const quotationPricingContextRepository = {
  header: (db: Executor, quotationId: number) =>
    db
      .selectFrom('quotation')
      .select([
        'id',
        'startDate',
        'endDate',
        'pricingDate',
        'payingGuestCount',
        'focGuestCount',
        'marketSegmentId',
        'currencyCode',
        'exchangeRateBaseCurrency',
        'exchangeRate',
        'markupPercent',
        'supplierFocToCustomer',
        'singleRoomSupplement',
        'sentAt',
      ])
      .where('id', '=', quotationId)
      .executeTakeFirst(),

  /**
   * Dòng + NCC (suy từ tài nguyên của dòng/giá như `quotation-display.repository`), hạng sao KS,
   * khu vực, FOC của ô giá, và dòng có đang được cộng vào tổng (`v_active_quotation_items`).
   */
  items: (db: Executor, quotationId: number) =>
    db
      .selectFrom('quotationItem as qi')
      .leftJoin('tourItem as ti', 'ti.id', 'qi.tourItemId')
      .leftJoin('tourDay as td', 'td.id', 'ti.tourDayId')
      .leftJoin('servicePrice as sp', 'sp.id', 'qi.servicePriceId')
      .leftJoin('roomType as rt', (j) =>
        j.onRef('rt.id', '=', sql<number>`coalesce(ti.room_type_id, sp.room_type_id)`),
      )
      .leftJoin('hotel as h', 'h.id', 'rt.hotelId')
      .leftJoin('vehicleRoute as vr', (j) =>
        j.onRef('vr.id', '=', sql<number>`coalesce(ti.vehicle_route_id, sp.vehicle_route_id)`),
      )
      .leftJoin('visaService as vs', (j) =>
        j.onRef('vs.id', '=', sql<number>`coalesce(ti.visa_service_id, sp.visa_service_id)`),
      )
      .leftJoin('menuPackage as mp', (j) =>
        j.onRef('mp.id', '=', sql<number>`coalesce(ti.menu_package_id, sp.menu_package_id)`),
      )
      .leftJoin('restaurant as r', 'r.id', 'mp.restaurantId')
      .leftJoin('ticketType as tt', (j) =>
        j.onRef('tt.id', '=', sql<number>`coalesce(ti.ticket_type_id, sp.ticket_type_id)`),
      )
      .leftJoin('attraction as a', 'a.id', 'tt.attractionId')
      .leftJoin('priceContract as pc', 'pc.id', 'sp.priceContractId')
      .leftJoin('supplier as s', (j) =>
        j.onRef(
          's.id',
          '=',
          sql<number>`coalesce(h.supplier_id, vr.supplier_id, vs.supplier_id, r.supplier_id, a.supplier_id, pc.supplier_id)`,
        ),
      )
      .select([
        'qi.id',
        'qi.itemType',
        'qi.priceSource',
        'td.dayNumber',
        's.id as supplierId',
        'qi.quantity',
        'qi.occurrenceCount',
        'qi.costQuantity',
        'qi.saleQuantity',
        'qi.supplierFocQuantity',
        'qi.focMode',
        'sp.focPaidQuantity',
        'sp.focFreeQuantity',
        'sp.singleSupplement',
        'sp.currencyCode as priceCurrencyCode',
        'qi.baseCostUnitPrice',
        'qi.salePriceMode',
        'qi.unitPrice',
        'qi.costUnitPrice',
        'qi.markupPercent',
        'qi.sourceUnitPrice',
        'qi.sourceCurrencyCode',
        'qi.conversionRate',
        'qi.costTotalAmount',
        'qi.totalAmount',
        'qi.isApplied',
        'qi.singleRoomCount',
        'qi.singleSupplementOverride',
        'qi.singleSupplementCostTotal',
        'qi.singleSupplementTotal',
      ])
      .select(sql<string | null>`coalesce(ti.service_category, s.service_category)`.as('serviceCategory'))
      .select(
        sql<number | null>`case when coalesce(ti.service_category, s.service_category) = 'TRANSPORT'
          then s.vehicle_region_id else s.country_id end`.as('regionId'),
      )
      // Hạng sao: số sao + hạng tương đương (KS chưa ghi hạng = STANDARD), như hotelStarTierIds.
      .select(
        sql<number[]>`coalesce((select array_agg(st.id) from bbk_travel.star_tier st
          where h.id is not null and st.stars = h.star_rating
            and st.equivalent_tier = coalesce(h.equivalent_tier, 'STANDARD')), '{}')`.as('starTierIds'),
      )
      .select(
        sql<boolean>`exists (select 1 from bbk_travel.v_active_quotation_items v where v.id = qi.id)`.as(
          'included',
        ),
      )
      .where('qi.quotationId', '=', quotationId)
      .orderBy('qi.itemOrder')
      .execute(),

  /**
   * Giá xe cùng tuyến (cùng NCC, cùng đơn vị tính) còn hiệu lực ở ngày dùng của dòng, kèm số chỗ — để
   * bậc khách đổi loại xe (BE-RUL bậc pax). `current` = giá đang gắn trên dòng.
   */
  vehicleChoices: (db: Executor, quotationId: number) =>
    db
      .selectFrom('quotationItem as qi')
      .innerJoin('quotation as q', 'q.id', 'qi.quotationId')
      .innerJoin('servicePrice as cur', 'cur.id', 'qi.servicePriceId')
      .innerJoin('vehicleType as cvt', 'cvt.id', 'cur.vehicleTypeId')
      .leftJoin('tourItem as ti', 'ti.id', 'qi.tourItemId')
      .leftJoin('tourDay as td', 'td.id', 'ti.tourDayId')
      .innerJoin('servicePrice as sp', (j) =>
        j
          .onRef('sp.vehicleRouteId', '=', 'cur.vehicleRouteId')
          .onRef('sp.pricingUnit', '=', 'cur.pricingUnit')
          .on('sp.isActive', '=', true),
      )
      .innerJoin('vehicleType as vt', 'vt.id', 'sp.vehicleTypeId')
      .select([
        'qi.id as itemId',
        'cvt.seatCapacity as currentSeats',
        'sp.id as priceId',
        'vt.seatCapacity as seats',
        'sp.netPrice',
        'sp.currencyCode',
        'sp.focPaidQuantity',
        'sp.focFreeQuantity',
      ])
      .where('qi.quotationId', '=', quotationId)
      .where((eb) =>
        eb.or([
          eb('sp.marketSegmentId', 'is', null),
          eb('sp.marketSegmentId', '=', eb.ref('q.marketSegmentId')),
        ]),
      )
      .where(
        sql<boolean>`q.start_date + coalesce(td.day_number - 1, 0) between sp.valid_from and sp.valid_to`,
      )
      .orderBy('qi.id')
      .orderBy('vt.seatCapacity')
      .execute(),

  /** Quy tắc ứng viên: đang áp dụng, hiệu lực giao khoảng ngày của báo giá. */
  candidateRuleIds: async (db: Executor, from: string, to: string) => {
    const rows = await db
      .selectFrom('pricingRule')
      .select('id')
      .where('status', '=', 'ACTIVE')
      .where('validFrom', '<=', to)
      .where('validTo', '>=', from)
      .execute();
    return rows.map((r) => r.id);
  },

  seasons: (db: Executor, from: string, to: string) =>
    db
      .selectFrom('season')
      .select(['id', 'startDate', 'endDate', 'priority', 'disabled'])
      .where('startDate', '<=', to)
      .where('endDate', '>=', from)
      .execute(),

  eventRanges: (db: Executor, from: string, to: string) =>
    db
      .selectFrom('pricingEvent as e')
      .innerJoin('pricingEventRange as r', 'r.eventId', 'e.id')
      .select(['e.code', 'e.disabled', 'r.dateFrom', 'r.dateTo'])
      .where('r.dateFrom', '<=', to)
      .where('r.dateTo', '>=', from)
      .execute(),

  segment: (db: Executor, id: number) =>
    db.selectFrom('marketSegment').select(['markupMin', 'markupMax']).where('id', '=', id).executeTakeFirst(),

  /** Sàn lãi gộp: giá trị có hiệu lực tại ngày đi, không có lịch sử thì giá trị hiện tại. */
  marginFloorPct: async (db: Executor, onDate: string) => {
    const row = await db
      .selectFrom('reference as r')
      .select([
        'r.value',
        sql<number | null>`(select h.value from bbk_travel.reference_history h
          where h.reference_id = r.id and h.effective_from <= ${onDate}::date + 1
          order by h.effective_from desc limit 1)`.as('valueOnDate'),
      ])
      .where('r.code', '=', 'MARGIN_FLOOR_PCT')
      .executeTakeFirst();
    return row ? Number(row.valueOnDate ?? row.value) : null;
  },

  adjustments: (db: Executor, quotationId: number) =>
    db
      .selectFrom('quotationItemAdjustment')
      .select([
        'quotationItemId',
        'pricingRuleId',
        'ruleCode',
        'ruleName',
        'kind',
        'source',
        'valueMode',
        'valueAmount',
        'valueCurrency',
        'focPaidQuantity',
        'focFreeQuantity',
        'hitOccurrences',
        'unitDelta',
        'totalDelta',
        'focQuantity',
        'isEnabled',
        'disabledReason',
        'decidedBy',
        'decidedAt',
      ])
      // DATE[] không có type parser riêng: đọc dạng chuỗi để không lệch múi giờ.
      .select(sql<string[]>`service_dates::text[]`.as('serviceDates'))
      .where('quotationId', '=', quotationId)
      .orderBy('quotationItemId')
      .orderBy('id')
      .execute(),

  /** Thay điều chỉnh của các dòng (quyết định bật/tắt đã được engine mang theo). */
  async replaceAdjustments(
    db: Executor,
    quotationId: number,
    itemIds: number[],
    rows: Insertable<DB['quotationItemAdjustment']>[],
  ) {
    if (itemIds.length === 0) return;
    await db
      .deleteFrom('quotationItemAdjustment')
      .where('quotationId', '=', quotationId)
      .where('quotationItemId', 'in', itemIds)
      .execute();
    if (rows.length) await db.insertInto('quotationItemAdjustment').values(rows).execute();
  },

  async setDecision(
    db: Executor,
    quotationId: number,
    ruleId: number,
    itemIds: number[] | null,
    v: { isEnabled: boolean; disabledReason: string | null; decidedBy: number },
  ) {
    let q = db
      .updateTable('quotationItemAdjustment')
      .set({ ...v, decidedAt: new Date() })
      .where('quotationId', '=', quotationId)
      .where('pricingRuleId', '=', ruleId);
    if (itemIds) q = q.where('quotationItemId', 'in', itemIds);
    const res = await q.executeTakeFirst();
    return Number(res.numUpdatedRows);
  },

  /** Sao chép điều chỉnh sang phiên bản mới, ghép dòng theo item_order. */
  async copyAdjustments(db: Executor, fromId: number, toId: number) {
    await sql`
      INSERT INTO bbk_travel.quotation_item_adjustment (
        quotation_id, quotation_item_id, pricing_rule_id, rule_code, rule_name, kind, source,
        value_mode, value_amount, value_currency, foc_paid_quantity, foc_free_quantity, service_dates,
        hit_occurrences, unit_delta, total_delta, foc_quantity, is_enabled, disabled_reason,
        decided_by, decided_at, computed_at)
      SELECT ${toId}, dst.id, a.pricing_rule_id, a.rule_code, a.rule_name, a.kind, a.source,
        a.value_mode, a.value_amount, a.value_currency, a.foc_paid_quantity, a.foc_free_quantity,
        a.service_dates, a.hit_occurrences, a.unit_delta, a.total_delta, a.foc_quantity, a.is_enabled,
        a.disabled_reason, a.decided_by, a.decided_at, a.computed_at
      FROM bbk_travel.quotation_item_adjustment a
      JOIN bbk_travel.quotation_item src ON src.id = a.quotation_item_id
      JOIN bbk_travel.quotation_item dst ON dst.quotation_id = ${toId} AND dst.item_order = src.item_order
      WHERE a.quotation_id = ${fromId}
      ORDER BY a.id`.execute(db);
  },
};

export type QuotationPricingContextRepository = typeof quotationPricingContextRepository;
