import { sql, type Insertable, type Updateable } from 'kysely';
import type { DB, Executor } from '../../db/database.js';
import { offsetOf } from '../../shared/http/pagination.js';
import { compact, hasKeys } from '../../shared/object.js';
import type { QuotationListQuery } from './quotations.schemas.js';
import type { PaxTierPriceSnapshot } from './quotation-pax-tier-snapshot.js';

const HEADER_COLUMNS = [
  'q.id',
  'q.quotationNumber',
  'q.versionNumber',
  'q.versionReason',
  'q.status',
  'q.approvalStatus',
  'q.tourId',
  't.name as tourName',
  't.code as tourCode',
  'q.partnerAgentId',
  'pa.name as partnerName',
  'q.marketSegmentId',
  'q.createdBy',
  // Họ tên kiểu Việt: họ · đệm · tên — Trưởng BP Thị trường thấy ai tạo báo giá mình đang duyệt.
  sql<string>`concat_ws(' ', creator.last_name, creator.middle_name, creator.first_name)`.as('createdByName'),
  'q.startDate',
  'q.endDate',
  'q.payingGuestCount',
  'q.focGuestCount',
  'q.currencyCode',
  'q.exchangeRateBaseCurrency',
  'q.exchangeRate',
  'q.markupPercent',
  'q.isNoShopping',
  'q.supplierFocToCustomer',
  'q.totalCostAmount',
  'q.totalAmount',
  'q.pricePerPerson',
  'q.singleRoomSupplement',
  'q.validUntil',
  'q.pricingDate',
  'q.createdAt',
  'q.sentAt',
  'q.confirmedAt',
  'q.cancelledAt',
  'q.cancelReason',
  'q.statusReason',
  'q.archivedAt',
  'q.deletedAt',
  'applied.id as appliedVersionId',
  'applied.versionNumber as appliedVersionNumber',
  'grp.id as groupId',
  'grp.status as groupStatus',
] as const;

const headerQuery = (db: Executor) =>
  db
    .selectFrom('quotation as q')
    .innerJoin('tour as t', 't.id', 'q.tourId')
    .innerJoin('partnerAgent as pa', 'pa.id', 'q.partnerAgentId')
    .innerJoin('appUser as creator', 'creator.id', 'q.createdBy')
    .leftJoin('quotationApplication as application', 'application.quotationNumber', 'q.quotationNumber')
    .leftJoin('quotation as applied', (j) =>
      j
        .onRef('applied.quotationNumber', '=', 'application.quotationNumber')
        .onRef('applied.versionNumber', '=', 'application.versionNumber')
        .on('applied.status', '=', 'CONFIRMED')
        .on('applied.deletedAt', 'is', null)
        .on('applied.archivedAt', 'is', null),
    )
    // Đoàn của cả mã báo giá (mọi phiên bản): ưu tiên đoàn còn hiệu lực, rồi đoàn mới nhất.
    .leftJoin(
      (eb) =>
        eb
          .selectFrom('travelGroup as g')
          .innerJoin('quotation as gq', 'gq.id', 'g.quotationId')
          .distinctOn('gq.quotationNumber')
          .select(['g.id', 'g.status', 'gq.quotationNumber'])
          .orderBy('gq.quotationNumber')
          .orderBy(sql`g.status = 'CANCELLED'`)
          .orderBy('g.id', 'desc')
          .as('grp'),
      (j) => j.onRef('grp.quotationNumber', '=', 'q.quotationNumber'),
    );

export type QuotationRow = Awaited<ReturnType<typeof quotationsRepository.findById>>;
export type QuotationInsert = Insertable<DB['quotation']>;

export const quotationsRepository = {
  /**
   * viewerId: bản DRAFT/READY chỉ người tạo và người được cấp quyền thấy (issue #110).
   * reviewer (Trưởng BP Thị trường): mọi bản đã gửi + nháp đã gửi duyệt (approval_status ≠ NONE); nháp chưa gửi duyệt của
   * người khác thì không. ownOnly (seller): ngoài bản đã chốt, chỉ người tạo / người được cấp thấy.
   */
  async list(
    db: Executor,
    q: QuotationListQuery & {
      createdById?: number;
      viewerId?: number;
      managedById?: number;
      reviewer?: boolean;
      ownOnly?: boolean;
    },
  ) {
    let base = headerQuery(db).where('q.deletedAt', 'is', null);
    const collaboratorOf = (userId: number) =>
      sql<boolean>`exists (select 1 from bbk_travel.quotation_collaborator c
        where c.quotation_number = q.quotation_number and c.user_id = ${userId})`;
    const viewerId = q.viewerId;
    // Lọc theo quyền xem (quotation-access.ts). Trưởng BP Thị trường (reviewer): như người chỉ xem + nháp đã gửi duyệt.
    if (viewerId !== undefined)
      base = base.where((eb) =>
        eb.or([
          eb('q.status', '=', 'CONFIRMED'),
          ...(q.ownOnly && !q.reviewer ? [] : [eb('q.status', 'not in', ['DRAFT', 'READY'])]),
          ...(q.reviewer ? [eb('q.approvalStatus', '<>', 'NONE')] : []),
          eb('q.createdBy', '=', viewerId),
          collaboratorOf(viewerId),
        ]),
      );
    const managedById = q.managedById;
    if (managedById !== undefined)
      base = base.where((eb) => eb.or([eb('q.createdBy', '=', managedById), collaboratorOf(managedById)]));
    if (q.status) base = base.where('q.status', '=', q.status);
    if (q.approvalStatus) base = base.where('q.approvalStatus', '=', q.approvalStatus);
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

  /** Đoàn còn hiệu lực (chưa huỷ) của mã báo giá; từ "Đang chạy" trở đi thì báo giá bị khoá. */
  activeGroupInFamily: (db: Executor, quotationNumber: string) =>
    db
      .selectFrom('travelGroup as g')
      .innerJoin('quotation as q', 'q.id', 'g.quotationId')
      .select(['g.id', 'g.status'])
      .where('q.quotationNumber', '=', quotationNumber)
      .where('g.status', '!=', 'CANCELLED')
      .executeTakeFirst(),

  /** Chọn bản áp dụng: đoàn đang "Chuẩn bị" chuyển sang gắn bản này (kiểm tra khoá trong DB). */
  async attachGroup(db: Executor, id: number) {
    await sql`select bbk_travel.attach_travel_group(${id}, false)`.execute(db);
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
  /** Gửi + chốt bảng giá bậc vào export_snapshot (NULL = bản cũ, không có bảng giá). */
  async send(db: Executor, id: number, paxTierPrices?: PaxTierPriceSnapshot | null) {
    const payload = paxTierPrices ? JSON.stringify(paxTierPrices) : null;
    await sql`select bbk_travel.send_quotation(${id}, ${payload}::jsonb)`.execute(db);
  },
  async confirm(db: Executor, id: number) {
    await sql`select bbk_travel.confirm_quotation(${id})`.execute(db);
  },
  async markUnderReview(db: Executor, id: number, reason: string) {
    await sql`select bbk_travel.mark_quotation_under_review(${id}, ${reason})`.execute(db);
  },
  async cancel(db: Executor, id: number, reason: string) {
    await sql`select bbk_travel.cancel_quotation(${id}, ${reason})`.execute(db);
  },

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

  /** Lịch sử đổi trạng thái kèm lý do (mới nhất trước) — nguồn duy nhất giữ lại mọi lý do đã nhập. */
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
        sql<string | null>`concat_ws(' ', u.last_name, u.middle_name, u.first_name)`.as('changedByName'),
        'h.changedAt',
      ])
      .where('h.quotationId', '=', quotationId)
      .orderBy('h.changedAt', 'desc')
      .execute(),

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
