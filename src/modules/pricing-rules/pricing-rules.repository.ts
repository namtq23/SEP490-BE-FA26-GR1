import { sql, type Insertable, type Updateable } from 'kysely';
import type { DB, Executor } from '../../db/database.js';

export type RuleRow = Awaited<ReturnType<typeof pricingRulesRepository.findRule>> & object;
export type ConditionRow = Awaited<ReturnType<typeof pricingRulesRepository.listConditions>>[number];
export type ConditionInsert = Omit<Insertable<DB['pricingRuleCondition']>, 'ruleId'>;

/** Bảng danh mục để kiểm tra id trong điều kiện `in` (region = khu vực/quốc gia). */
const CATALOG_TABLE = {
  segment: 'marketSegment',
  season: 'season',
  star_tier: 'starTier',
  region: 'country',
} as const;
export type CatalogAttribute = keyof typeof CATALOG_TABLE;

export interface RuleFilter {
  /** `general` = quy tắc chung (supplier_id NULL), `supplier` = quy tắc riêng NCC. */
  scope: 'general' | 'supplier';
  serviceCategory?: string;
  status?: string;
  supplierId?: number;
}

export const pricingRulesRepository = {
  listRules: (db: Executor, f: RuleFilter) => {
    let q = db.selectFrom('pricingRule').selectAll();
    q = f.scope === 'general' ? q.where('supplierId', 'is', null) : q.where('supplierId', 'is not', null);
    if (f.serviceCategory) q = q.where(sql<boolean>`${f.serviceCategory} = ANY(service_categories)`);
    if (f.status) q = q.where('status', '=', f.status);
    if (f.supplierId) q = q.where('supplierId', '=', f.supplierId);
    return q.orderBy('code', 'asc').execute();
  },
  findRule: (db: Executor, id: number) =>
    db.selectFrom('pricingRule').selectAll().where('id', '=', id).executeTakeFirst(),
  findRulesByIds: (db: Executor, ids: number[]) =>
    ids.length === 0
      ? Promise.resolve([])
      : db.selectFrom('pricingRule').selectAll().where('id', 'in', ids).execute(),
  listConditions: (db: Executor, ruleIds: number[]) =>
    ruleIds.length === 0
      ? Promise.resolve([])
      : db
          .selectFrom('pricingRuleCondition')
          .selectAll()
          .where('ruleId', 'in', ruleIds)
          .orderBy('ruleId')
          .orderBy('sortOrder')
          .execute(),

  /** Số lớn nhất trong mã `QT-NNNN` để sinh mã kế tiếp. */
  maxCodeNumber: (db: Executor) =>
    db
      .selectFrom('pricingRule')
      .select(sql<number | null>`max(substring(code from 4)::int)`.as('maxNo'))
      .where('code', '~', '^QT-[0-9]+$')
      .executeTakeFirst(),
  insertRule: (db: Executor, v: Insertable<DB['pricingRule']>) =>
    db.insertInto('pricingRule').values(v).returningAll().executeTakeFirstOrThrow(),
  updateRule: (db: Executor, id: number, v: Updateable<DB['pricingRule']>) =>
    db
      .updateTable('pricingRule')
      .set({ ...v, updatedAt: new Date() })
      .where('id', '=', id)
      .returningAll()
      .executeTakeFirst(),
  /** Điều kiện luôn được thay toàn bộ (form gửi lại cả danh sách). */
  /** Số dòng báo giá đã sinh điều chỉnh từ quy tắc (FK ON DELETE RESTRICT). */
  countAdjustments: async (db: Executor, ruleId: number) => {
    const row = await db
      .selectFrom('quotationItemAdjustment')
      .select((eb) => eb.fn.countAll<string>().as('items'))
      .where('pricingRuleId', '=', ruleId)
      .executeTakeFirstOrThrow();
    return Number(row.items);
  },
  /** Báo giá (chưa xoá) có dòng điều chỉnh sinh từ quy tắc, mới khởi hành trước. */
  listQuotationUsages: (db: Executor, ruleId: number) =>
    db
      .selectFrom('quotationItemAdjustment as a')
      .innerJoin('quotation as q', 'q.id', 'a.quotationId')
      .innerJoin('partnerAgent as pa', 'pa.id', 'q.partnerAgentId')
      .leftJoin('tour as t', 't.id', 'q.tourId')
      .where('a.pricingRuleId', '=', ruleId)
      .where('q.deletedAt', 'is', null)
      .groupBy(['q.id', 'pa.name', 't.name'])
      .select([
        'q.id',
        'q.quotationNumber',
        'q.versionNumber',
        'q.status',
        'q.startDate',
        'q.endDate',
        'q.createdBy',
        'q.currencyCode',
        'pa.name as partnerName',
        't.name as tourName',
        'q.archivedAt',
      ])
      // Bản hiện hành của mã báo giá: bản đã xác nhận mới nhất; chưa có thì bản đã gửi / đang xem xét mới nhất.
      .select(
        sql<number | null>`(select q2.id from bbk_travel.quotation q2
          where q2.quotation_number = q.quotation_number and q2.deleted_at is null and q2.archived_at is null
            and q2.status in ('CONFIRMED', 'SENT', 'UNDER_REVIEW')
          order by (q2.status = 'CONFIRMED') desc, q2.version_number desc limit 1)`.as('currentVersionId'),
      )
      .select(sql<string>`count(distinct a.quotation_item_id)`.as('itemCount'))
      .select(sql<boolean>`bool_or(a.is_enabled)`.as('enabled'))
      .select(sql<string | null>`sum(a.total_delta) filter (where a.is_enabled)`.as('totalDelta'))
      .orderBy('q.startDate', 'desc')
      .orderBy('q.quotationNumber')
      .orderBy('q.versionNumber', 'desc')
      .execute(),
  /** Điều kiện xoá theo (ON DELETE CASCADE). */
  deleteRule: (db: Executor, id: number) => db.deleteFrom('pricingRule').where('id', '=', id).execute(),
  replaceConditions: async (db: Executor, ruleId: number, rows: ConditionInsert[]) => {
    await db.deleteFrom('pricingRuleCondition').where('ruleId', '=', ruleId).execute();
    if (rows.length > 0)
      await db
        .insertInto('pricingRuleCondition')
        .values(rows.map((r) => ({ ...r, ruleId })))
        .execute();
  },

  supplierCategory: (db: Executor, supplierId: number) =>
    db
      .selectFrom('supplier')
      .select(['id', 'name', 'serviceCategory'])
      .where('id', '=', supplierId)
      .executeTakeFirst(),
  /** Id nào trong danh sách có thật trong bảng danh mục tương ứng. */
  existingCatalogIds: async (db: Executor, attribute: CatalogAttribute, ids: number[]) => {
    const rows = await db.selectFrom(CATALOG_TABLE[attribute]).select('id').where('id', 'in', ids).execute();
    return rows.map((r) => r.id);
  },
  /** Mã sự kiện nào có trong danh mục (điều kiện `event` khớp theo code). */
  existingEventCodes: async (db: Executor, codes: string[]) => {
    const rows = await db.selectFrom('pricingEvent').select('code').where('code', 'in', codes).execute();
    return rows.map((r) => r.code);
  },
  /** Quy tắc vận chuyển dùng vùng miền (Miền Bắc/Trung/Nam) thay cho khu vực/quốc gia. */
  existingVehicleRegionIds: async (db: Executor, ids: number[]) => {
    const rows = await db.selectFrom('vehicleRegion').select('id').where('id', 'in', ids).execute();
    return rows.map((r) => r.id);
  },
};

export type PricingRulesRepository = typeof pricingRulesRepository;
