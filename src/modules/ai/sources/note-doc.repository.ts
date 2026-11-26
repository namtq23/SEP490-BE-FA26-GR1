import { sql } from 'kysely';
import type { Executor } from '../../../db/database.js';

/** NCC sở hữu một giá (KS / tuyến xe / visa / nhà hàng / cảnh điểm) — như prices.repository.listBySupplier. */
const OWNER = sql<number>`coalesce(h.supplier_id, vr.supplier_id, vs.supplier_id, r.supplier_id, a.supplier_id)`;
const SERVICE_NAME = sql<string | null>`coalesce(
  h.name || ' – ' || rt.name, vr.name, vs.name, r.name || ' – ' || mp.name, a.name || ' – ' || tt.name)`;

const priceOwners = (db: Executor) =>
  db
    .selectFrom('servicePrice as p')
    .leftJoin('roomType as rt', 'rt.id', 'p.roomTypeId')
    .leftJoin('hotel as h', 'h.id', 'rt.hotelId')
    .leftJoin('vehicleRoute as vr', 'vr.id', 'p.vehicleRouteId')
    .leftJoin('visaService as vs', 'vs.id', 'p.visaServiceId')
    .leftJoin('menuPackage as mp', 'mp.id', 'p.menuPackageId')
    .leftJoin('restaurant as r', 'r.id', 'mp.restaurantId')
    .leftJoin('ticketType as tt', 'tt.id', 'p.ticketTypeId')
    .leftJoin('attraction as a', 'a.id', 'tt.attractionId');

/** Dữ liệu dựng tài liệu từ ghi chú trong DB (spec BE-AQA §4): điều kiện giá, khảo sát, phản hồi, visa. */
export const noteDocRepository = {
  servicePrice: (db: Executor, id: number) =>
    priceOwners(db)
      .innerJoin('supplier as s', (j) => j.on('s.id', '=', OWNER))
      .leftJoin('season as se', 'se.id', 'p.seasonId')
      .leftJoin('marketSegment as ms', 'ms.id', 'p.marketSegmentId')
      .leftJoin('priceContract as pc', 'pc.id', 'p.priceContractId')
      .select([
        'p.id',
        'p.conditions',
        'p.validFrom',
        'p.validTo',
        'p.isActive',
        'se.name as seasonName',
        'ms.name as marketName',
        'pc.contractNumber',
        's.id as supplierId',
        's.name as supplierName',
        's.serviceCategory',
      ])
      .select(SERVICE_NAME.as('serviceName'))
      .where('p.id', '=', id)
      .executeTakeFirst(),

  /** Giá đang dùng có điều kiện của một HĐ × mùa — sắp bị ẩn khi duyệt bảng giá mới. */
  activeConditionPriceIds: async (db: Executor, priceContractId: number, seasonId: number) =>
    (
      await db
        .selectFrom('servicePrice')
        .select('id')
        .where('priceContractId', '=', priceContractId)
        .where('seasonId', '=', seasonId)
        .where('isActive', '=', true)
        .where(sql<boolean>`nullif(btrim(conditions), '') is not null`)
        .execute()
    ).map((r) => r.id),

  servicePriceIds: async (db: Executor) =>
    (
      await db
        .selectFrom('servicePrice')
        .select('id')
        .where('isActive', '=', true)
        .where(sql<boolean>`nullif(btrim(conditions), '') is not null`)
        .execute()
    ).map((r) => r.id),

  survey: (db: Executor, id: number) =>
    db
      .selectFrom('surveys as sv')
      .innerJoin('supplier as s', 's.id', 'sv.supplierId')
      .select([
        'sv.id',
        'sv.status',
        'sv.surveyDate',
        'sv.generalNote',
        'sv.reviewComment',
        's.id as supplierId',
        's.name as supplierName',
        's.serviceCategory',
      ])
      .where('sv.id', '=', id)
      .executeTakeFirst(),

  surveyScores: (db: Executor, surveyId: number) =>
    db
      .selectFrom('surveyScores as sc')
      .leftJoin('surveyCriteria as c', 'c.code', 'sc.criterionId')
      .select([
        'sc.score',
        'sc.note',
        sql<string>`coalesce(sc.criterion_name, c.name, sc.criterion_id)`.as('name'),
      ])
      .where('sc.surveyId', '=', surveyId)
      .orderBy(sql`coalesce(c.sort_order, 999)`)
      .orderBy('sc.id')
      .execute(),

  surveyIds: async (db: Executor) =>
    (
      await db.selectFrom('surveys').select('id').where('status', 'in', ['submitted', 'reviewed']).execute()
    ).map((r) => r.id),

  feedback: (db: Executor, id: number) =>
    db
      .selectFrom('quotationFeedback as f')
      .innerJoin('quotation as q', 'q.id', 'f.quotationId')
      .leftJoin('tour as t', 't.id', 'q.tourId')
      .leftJoin('marketSegment as ms', 'ms.id', 'q.marketSegmentId')
      .select([
        'f.id',
        'f.quotationId',
        'f.nationality',
        'f.recommendScore',
        'f.bestComment',
        'f.improveComment',
        'f.respondentName',
        'f.importedAt',
        'q.quotationNumber',
        't.name as tourName',
        'ms.name as market',
      ])
      .where('f.id', '=', id)
      .executeTakeFirst(),

  /** Các NCC có giá được dùng trong báo giá (để lọc phản hồi theo NCC). */
  quotationSupplierIds: async (db: Executor, quotationId: number) =>
    (
      await priceOwners(db)
        .innerJoin('quotationItem as qi', 'qi.servicePriceId', 'p.id')
        .select(OWNER.as('supplierId'))
        .distinct()
        .where('qi.quotationId', '=', quotationId)
        .execute()
    )
      .map((r) => Number(r.supplierId))
      .filter((n) => Number.isFinite(n) && n > 0),

  feedbackIds: async (db: Executor) =>
    (
      await db
        .selectFrom('quotationFeedback')
        .select('id')
        .where(
          sql<boolean>`coalesce(nullif(btrim(best_comment), ''), nullif(btrim(improve_comment), '')) is not null`,
        )
        .execute()
    ).map((r) => r.id),

  visa: (db: Executor, id: number) =>
    db
      .selectFrom('visaService as v')
      .innerJoin('supplier as s', 's.id', 'v.supplierId')
      .leftJoin('visaType as vt', 'vt.id', 'v.visaTypeId')
      .select([
        'v.id',
        'v.name',
        'v.country',
        'v.countryId',
        'v.serviceLevel',
        'v.serviceTier',
        'v.serviceLocation',
        'v.airportCode',
        'v.processingDays',
        'v.processNotes',
        'vt.name as visaType',
        's.id as supplierId',
        's.name as supplierName',
        's.serviceCategory',
      ])
      .where('v.id', '=', id)
      .executeTakeFirst(),

  exemptions: (db: Executor, countryId: number) =>
    db
      .selectFrom('visaExemption as e')
      .innerJoin('administrativeArea as ar', 'ar.id', 'e.administrativeAreaId')
      .leftJoin('country as n', 'n.id', 'e.nationalityCountryId')
      .select([
        'e.documentType',
        'e.maxStayDays',
        'e.note',
        'e.nationalityCountryId',
        'ar.name as area',
        'n.name as nationality',
      ])
      .where('e.countryId', '=', countryId)
      .where('e.disabled', '=', false)
      .orderBy('e.id')
      .execute(),

  /** Dịch vụ visa có ghi chú quy trình, hoặc nước làm visa có miễn thị thực. */
  visaIds: async (db: Executor) =>
    (
      await db
        .selectFrom('visaService as v')
        .select('v.id')
        .where((eb) =>
          eb.or([
            eb(sql`nullif(btrim(v.process_notes), '')`, 'is not', null),
            eb.exists(
              eb
                .selectFrom('visaExemption as e')
                .select('e.id')
                .whereRef('e.countryId', '=', 'v.countryId')
                .where('e.disabled', '=', false),
            ),
          ]),
        )
        .execute()
    ).map((r) => r.id),

  visaIdsOfCountry: async (db: Executor, countryId: number) =>
    (await db.selectFrom('visaService').select('id').where('countryId', '=', countryId).execute()).map(
      (r) => r.id,
    ),
};

export type NoteDocRepository = typeof noteDocRepository;
