import { sql } from 'kysely';
import type { Executor } from '../../db/database.js';

export interface GuestRow {
  fullName: string;
  gender: string | null;
  dateOfBirth: string | null;
  nationalityCountryId: number | null;
  passportNumber: string | null;
  passportIssuedOn: string | null;
  passportExpiresOn: string | null;
  visaTypeId: number | null;
  specialRequests: string[];
  specialNote: string | null;
}

/** Điều kiện của đoàn cho bước "Chuẩn bị đoàn → Đang chạy" (UC-D01). */
export interface RosterReadiness {
  guestCount: number;
  expectedCount: number;
  /** Khách có loại visa nhưng nhân viên visa chưa chọn dịch vụ. */
  visaPending: number;
}

export const guestsRepository = {
  findQuotation: (db: Executor, id: number) =>
    db
      .selectFrom('quotation as q')
      .leftJoin('tour as t', 't.id', 'q.tourId')
      .leftJoin('partnerAgent as pa', 'pa.id', 'q.partnerAgentId')
      .select([
        'q.id',
        'q.quotationNumber',
        'q.versionNumber',
        'q.status',
        'q.fulfilmentStage',
        'q.createdBy',
        'q.payingGuestCount',
        'q.focGuestCount',
        'q.startDate',
        'q.endDate',
        't.name as tourName',
        'pa.name as partnerName',
      ])
      .where('q.id', '=', id)
      .where('q.deletedAt', 'is', null)
      .executeTakeFirst(),

  list: (db: Executor, quotationId: number) =>
    db
      .selectFrom('quotationGuest as g')
      .leftJoin('country as c', 'c.id', 'g.nationalityCountryId')
      .leftJoin('visaType as vt', 'vt.id', 'g.visaTypeId')
      .leftJoin('visaService as vs', 'vs.id', 'g.visaServiceId')
      .leftJoin('supplier as s', 's.id', 'vs.supplierId')
      .select([
        'g.id',
        'g.sortOrder',
        'g.fullName',
        'g.gender',
        'g.dateOfBirth',
        'g.nationalityCountryId',
        'c.name as nationalityName',
        'g.passportNumber',
        'g.passportIssuedOn',
        'g.passportExpiresOn',
        'g.visaTypeId',
        'vt.name as visaTypeName',
        'g.visaServiceId',
        'vs.name as visaServiceName',
        's.name as visaSupplierName',
        'g.specialRequests',
        'g.specialNote',
      ])
      .where('g.quotationId', '=', quotationId)
      .orderBy('g.sortOrder')
      .orderBy('g.id')
      .execute(),

  findGuest: (db: Executor, quotationId: number, guestId: number) =>
    db
      .selectFrom('quotationGuest')
      .select(['id', 'visaTypeId', 'nationalityCountryId'])
      .where('id', '=', guestId)
      .where('quotationId', '=', quotationId)
      .executeTakeFirst(),

  async nextSortOrder(db: Executor, quotationId: number): Promise<number> {
    const row = await db
      .selectFrom('quotationGuest')
      .select((eb) => eb.fn.max('sortOrder').as('maxOrder'))
      .where('quotationId', '=', quotationId)
      .executeTakeFirst();
    return Number(row?.maxOrder ?? 0) + 1;
  },

  /** Số hộ chiếu đã có trong đoàn (so không phân biệt hoa thường), để báo trùng trước khi ghi. */
  async existingPassports(db: Executor, quotationId: number, exceptGuestId?: number): Promise<Set<string>> {
    let q = db
      .selectFrom('quotationGuest')
      .select('passportNumber')
      .where('quotationId', '=', quotationId)
      .where('passportNumber', 'is not', null);
    if (exceptGuestId) q = q.where('id', '!=', exceptGuestId);
    const rows = await q.execute();
    return new Set(rows.map((r) => r.passportNumber!.toUpperCase()));
  },

  insertMany: (db: Executor, quotationId: number, firstOrder: number, rows: GuestRow[]) =>
    db
      .insertInto('quotationGuest')
      .values(rows.map((r, i) => ({ ...r, quotationId, sortOrder: firstOrder + i })))
      .returning('id')
      .execute(),

  update: (db: Executor, guestId: number, row: GuestRow) =>
    db.updateTable('quotationGuest').set(row).where('id', '=', guestId).execute(),

  remove: (db: Executor, guestId: number) => db.deleteFrom('quotationGuest').where('id', '=', guestId).execute(),

  setVisaService: (db: Executor, guestIds: number[], visaServiceId: number | null) =>
    db.updateTable('quotationGuest').set({ visaServiceId }).where('id', 'in', guestIds).execute(),

  /** Loại visa chọn được = loại đang có dịch vụ visa của NCC VISA còn hoạt động. */
  availableVisaTypes: (db: Executor) =>
    db
      .selectFrom('visaType as vt')
      .select(['vt.id', 'vt.code', 'vt.name'])
      .where((eb) =>
        eb.exists(
          eb
            .selectFrom('visaService as vs')
            .innerJoin('supplier as s', 's.id', 'vs.supplierId')
            .select('vs.id')
            .whereRef('vs.visaTypeId', '=', 'vt.id')
            .where('s.status', '=', 'ACTIVE'),
        ),
      )
      .orderBy('vt.name')
      .execute(),

  /**
   * Dịch vụ visa của NCC VISA đang hoạt động, đúng loại visa; kèm giá NET đang hiệu lực vào ngày đi
   * (giá mới nhất nếu nhiều dòng) và số ngày xử lý. `countryId` lọc dịch vụ dành cho quốc tịch đó hoặc mọi quốc tịch.
   */
  visaServices: (db: Executor, visaTypeId: number, onDate: string, countryId: number | null) => {
    let q = db
      .selectFrom('visaService as vs')
      .innerJoin('supplier as s', 's.id', 'vs.supplierId')
      .leftJoin('country as c', 'c.id', 'vs.countryId')
      .select([
        'vs.id',
        'vs.name',
        'vs.visaTypeId',
        'vs.processingDays',
        'vs.countryId',
        'c.name as countryName',
        's.id as supplierId',
        's.name as supplierName',
      ])
      .select((eb) => [
        eb
          .selectFrom('servicePrice as p')
          .select('p.netPrice')
          .whereRef('p.visaServiceId', '=', 'vs.id')
          .where('p.isActive', '=', true)
          .where('p.validFrom', '<=', onDate)
          .where((w) => w.or([w('p.validTo', 'is', null), w('p.validTo', '>=', onDate)]))
          .orderBy('p.validFrom', 'desc')
          .limit(1)
          .as('netPrice'),
        eb
          .selectFrom('servicePrice as p')
          .select('p.currencyCode')
          .whereRef('p.visaServiceId', '=', 'vs.id')
          .where('p.isActive', '=', true)
          .where('p.validFrom', '<=', onDate)
          .where((w) => w.or([w('p.validTo', 'is', null), w('p.validTo', '>=', onDate)]))
          .orderBy('p.validFrom', 'desc')
          .limit(1)
          .as('currencyCode'),
      ])
      .where('vs.visaTypeId', '=', visaTypeId)
      .where('s.status', '=', 'ACTIVE');
    if (countryId) q = q.where((w) => w.or([w('vs.countryId', 'is', null), w('vs.countryId', '=', countryId)]));
    return q.orderBy('s.name').orderBy('vs.name').execute();
  },

  findVisaService: (db: Executor, id: number) =>
    db
      .selectFrom('visaService as vs')
      .innerJoin('supplier as s', 's.id', 'vs.supplierId')
      .select(['vs.id', 'vs.visaTypeId', 'vs.countryId', 's.status as supplierStatus'])
      .where('vs.id', '=', id)
      .executeTakeFirst(),

  /** Khách cùng loại visa (và quốc tịch, khi dịch vụ chỉ dành cho một quốc tịch) để "Áp cho cả đoàn". */
  guestIdsForVisaType: (db: Executor, quotationId: number, visaTypeId: number, countryId: number | null) => {
    let q = db
      .selectFrom('quotationGuest')
      .select('id')
      .where('quotationId', '=', quotationId)
      .where('visaTypeId', '=', visaTypeId);
    if (countryId) q = q.where('nationalityCountryId', '=', countryId);
    return q.execute();
  },

  async readiness(db: Executor, quotationId: number): Promise<RosterReadiness> {
    const row = await db
      .selectFrom('quotation as q')
      .select((eb) => [
        sql<number>`q.paying_guest_count + q.foc_guest_count`.as('expectedCount'),
        eb
          .selectFrom('quotationGuest as g')
          .select((s) => s.fn.countAll<string>().as('n'))
          .whereRef('g.quotationId', '=', 'q.id')
          .as('guestCount'),
        eb
          .selectFrom('quotationGuest as g')
          .select((s) => s.fn.countAll<string>().as('n'))
          .whereRef('g.quotationId', '=', 'q.id')
          .where('g.visaTypeId', 'is not', null)
          .where('g.visaServiceId', 'is', null)
          .as('visaPending'),
      ])
      .where('q.id', '=', quotationId)
      .executeTakeFirstOrThrow();
    return {
      guestCount: Number(row.guestCount ?? 0),
      expectedCount: Number(row.expectedCount),
      visaPending: Number(row.visaPending ?? 0),
    };
  },

  /** Hàng việc của nhân viên visa: báo giá đang "Chuẩn bị đoàn" còn khách có loại visa chưa chọn dịch vụ. */
  visaQueue: (db: Executor) =>
    db
      .selectFrom('quotation as q')
      .innerJoin('quotationGuest as g', 'g.quotationId', 'q.id')
      .leftJoin('tour as t', 't.id', 'q.tourId')
      .leftJoin('partnerAgent as pa', 'pa.id', 'q.partnerAgentId')
      .select((eb) => [
        'q.id',
        'q.quotationNumber',
        'q.versionNumber',
        'q.startDate',
        't.name as tourName',
        'pa.name as partnerName',
        eb.fn.count<string>('g.id').filterWhere('g.visaTypeId', 'is not', null).as('visaGuests'),
        eb.fn
          .count<string>('g.id')
          .filterWhere((w) => w.and([w('g.visaTypeId', 'is not', null), w('g.visaServiceId', 'is', null)]))
          .as('visaPending'),
      ])
      .where('q.status', '=', 'CONFIRMED')
      .where('q.fulfilmentStage', '=', 'PREPARING')
      .where('q.deletedAt', 'is', null)
      .groupBy(['q.id', 't.name', 'pa.name'])
      .having(
        (h) =>
          h.fn
            .count('g.id')
            .filterWhere((w) => w.and([w('g.visaTypeId', 'is not', null), w('g.visaServiceId', 'is', null)])),
        '>',
        0,
      )
      .orderBy('q.startDate')
      .execute(),
};

export type GuestsRepository = typeof guestsRepository;
