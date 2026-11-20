import { sql, type Insertable, type Updateable } from 'kysely';
import type { DB, Executor } from '../../db/database.js';
import { offsetOf } from '../../shared/http/pagination.js';
import { compact, hasKeys } from '../../shared/object.js';
import type { QuotationListQuery } from './quotations.schemas.js';

const HEADER_COLUMNS = [
  'q.id',
  'q.quotationNumber',
  'q.versionNumber',
  'q.status',
  'q.tourId',
  't.name as tourName',
  't.code as tourCode',
  'q.partnerAgentId',
  'pa.name as partnerName',
  'q.marketSegmentId',
  'q.createdBy',
  'q.startDate',
  'q.endDate',
  'q.payingGuestCount',
  'q.focGuestCount',
  'q.currencyCode',
  'q.exchangeRateBaseCurrency',
  'q.exchangeRate',
  'q.markupPercent',
  'q.isNoShopping',
  'q.totalCostAmount',
  'q.totalAmount',
  'q.pricePerPerson',
  'q.singleRoomSupplement',
  'q.validUntil',
  'q.createdAt',
  'q.sentAt',
  'q.confirmedAt',
  'q.cancelledAt',
  'q.cancelReason',
  'q.statusReason',
  'q.archivedAt',
  'q.deletedAt',
] as const;

const headerQuery = (db: Executor) =>
  db
    .selectFrom('quotation as q')
    .innerJoin('tour as t', 't.id', 'q.tourId')
    .innerJoin('partnerAgent as pa', 'pa.id', 'q.partnerAgentId');

export type QuotationRow = Awaited<ReturnType<typeof quotationsRepository.findById>>;
export type QuotationInsert = Insertable<DB['quotation']>;

export const quotationsRepository = {
  async list(db: Executor, q: QuotationListQuery & { createdById?: number }) {
    let base = headerQuery(db).where('q.deletedAt', 'is', null);
    if (q.status) base = base.where('q.status', '=', q.status);
    if (q.partnerAgentId) base = base.where('q.partnerAgentId', '=', q.partnerAgentId);
    if (q.startDateFrom) base = base.where('q.startDate', '>=', q.startDateFrom);
    if (q.startDateTo) base = base.where('q.startDate', '<=', q.startDateTo);
    if (q.createdById) base = base.where('q.createdBy', '=', q.createdById);
    if (q.search) base = base.where('q.quotationNumber', 'ilike', `%${q.search}%`);
    const [rows, count] = await Promise.all([
      base
        .select(HEADER_COLUMNS)
        .orderBy('q.createdAt', 'desc')
        .orderBy('q.id', 'desc')
        .limit(q.pageSize)
        .offset(offsetOf(q))
        .execute(),
      base.select((eb) => eb.fn.countAll<number>().as('total')).executeTakeFirstOrThrow(),
    ]);
    return { rows, total: count.total };
  },

  findById: (db: Executor, id: number) =>
    headerQuery(db).select(HEADER_COLUMNS).where('q.id', '=', id).executeTakeFirst(),

  /** Dòng gốc (không join) — dùng khi sao chép phiên bản. */
  findRaw: (db: Executor, id: number) =>
    db.selectFrom('quotation').selectAll().where('id', '=', id).executeTakeFirst(),

  async insert(db: Executor, v: QuotationInsert): Promise<number> {
    const row = await db.insertInto('quotation').values(v).returning('id').executeTakeFirstOrThrow();
    return row.id;
  },

  async update(db: Executor, id: number, v: Updateable<DB['quotation']>): Promise<void> {
    const values = compact(v);
    if (hasKeys(values)) await db.updateTable('quotation').set(values).where('id', '=', id).execute();
  },

  async nextVersionNumber(db: Executor, quotationNumber: string): Promise<number> {
    const row = await db
      .selectFrom('quotation')
      .select((eb) => eb.fn.max('versionNumber').as('maxVersion'))
      .where('quotationNumber', '=', quotationNumber)
      .executeTakeFirst();
    return (row?.maxVersion ?? 0) + 1;
  },

  // ---- Vòng đời: gọi function trong DB (kiểm tra + snapshot nằm ở DB) ----
  async send(db: Executor, id: number, reason?: string) {
    await sql`select bbk_travel.send_quotation(${id}, ${reason ?? null})`.execute(db);
  },
  /** SENT -> UNDER_REVIEW: đối tác đã nhận và đang xem xét. */
  async review(db: Executor, id: number, reason?: string) {
    await sql`select bbk_travel.review_quotation(${id}, ${reason ?? null})`.execute(db);
  },
  async confirm(db: Executor, id: number, reason?: string) {
    await sql`select bbk_travel.confirm_quotation(${id}, ${reason ?? null})`.execute(db);
  },
  async cancel(db: Executor, id: number, reason: string) {
    await sql`select bbk_travel.cancel_quotation(${id}, ${reason})`.execute(db);
  },

  /** Lịch sử đổi trạng thái (một chiều, mới nhất trước). */
  listStatusHistory: (db: Executor, quotationId: number) =>
    db
      .selectFrom('quotationStatusHistory as h')
      .leftJoin('appUser as u', 'u.id', 'h.changedBy')
      .select([
        'h.id',
        'h.fromStatus',
        'h.toStatus',
        'h.reason',
        'h.changedBy',
        sql<string | null>`nullif(concat_ws(' ', u.last_name, u.middle_name, u.first_name), '')`.as(
          'changedByName',
        ),
        'h.changedAt',
      ])
      .where('h.quotationId', '=', quotationId)
      .orderBy('h.changedAt', 'desc')
      .orderBy('h.id', 'desc')
      .execute(),

  async generateCostEstimate(
    db: Executor,
    id: number,
    estimateNumber: string,
    version: number,
  ): Promise<number> {
    const { rows } = await sql<{ id: number }>`
      select bbk_travel.generate_cost_estimate(${id}, ${estimateNumber}, ${version}) as id`.execute(db);
    return rows[0]!.id;
  },

  listCostEstimates: (db: Executor, quotationId: number) =>
    db
      .selectFrom('vCostEstimateSummary')
      .selectAll()
      .where('quotationId', '=', quotationId)
      .orderBy('id')
      .execute(),

  findCostEstimate: (db: Executor, id: number) =>
    db.selectFrom('vCostEstimateSummary').selectAll().where('id', '=', id).executeTakeFirst(),

  findExportSnapshot: (db: Executor, id: number) =>
    db.selectFrom('quotation').select(['exportSnapshot', 'sentAt']).where('id', '=', id).executeTakeFirst(),

  async previewSnapshot(db: Executor, id: number) {
    const { rows } = await sql<{ snapshot: Record<string, unknown> | null }>`
      select bbk_travel.snapshot_quotation(${id}) as snapshot`.execute(db);
    return rows[0]?.snapshot ?? null;
  },

  // ---- Tổng hợp từ view ----
  listOptionTotals: (db: Executor, quotationId: number) =>
    db
      .selectFrom('vQuotationOptionTotals')
      .selectAll()
      .where('quotationId', '=', quotationId)
      .orderBy('code')
      .execute(),

  listDailyTotals: (db: Executor, quotationId: number) =>
    db
      .selectFrom('vQuotationDailyTotals')
      .select(['dayNumber', 'title', 'totalCostAmount', 'totalAmount'])
      .where('quotationId', '=', quotationId)
      .orderBy('dayNumber', (ob) => ob.asc().nullsLast())
      .execute(),
};

export type QuotationsRepository = typeof quotationsRepository;
