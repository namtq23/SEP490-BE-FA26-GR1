import type { Insertable, Updateable } from 'kysely';
import type { DB, Executor } from '../../db/database.js';
import { compact, hasKeys } from '../../shared/object.js';

export type ItemInsert = Insertable<DB['quotationItem']>;
export type ItemUpdate = Updateable<DB['quotationItem']>;

export const quotationItemsRepository = {
  // ---- Dòng báo giá ----
  listItems: (db: Executor, quotationId: number) =>
    db
      .selectFrom('quotationItem')
      .selectAll()
      .where('quotationId', '=', quotationId)
      .orderBy('itemOrder')
      .execute(),

  findItem: (db: Executor, quotationId: number, itemId: number) =>
    db
      .selectFrom('quotationItem')
      .selectAll()
      .where('id', '=', itemId)
      .where('quotationId', '=', quotationId)
      .executeTakeFirst(),

  /** UC-D09: dòng visa cũ = dịch vụ lịch trình loại VISA hoặc giá kho của dịch vụ visa. */
  async isVisaItem(db: Executor, quotationId: number, itemId: number): Promise<boolean> {
    const row = await db
      .selectFrom('quotationItem as qi')
      .leftJoin('tourItem as ti', 'ti.id', 'qi.tourItemId')
      .leftJoin('servicePrice as sp', 'sp.id', 'qi.servicePriceId')
      .select(['ti.serviceCategory', 'sp.visaServiceId'])
      .where('qi.id', '=', itemId)
      .where('qi.quotationId', '=', quotationId)
      .executeTakeFirst();
    return !!row && (row.serviceCategory === 'VISA' || row.visaServiceId !== null);
  },

  async nextItemOrder(db: Executor, quotationId: number): Promise<number> {
    const row = await db
      .selectFrom('quotationItem')
      .select((eb) => eb.fn.max('itemOrder').as('maxOrder'))
      .where('quotationId', '=', quotationId)
      .executeTakeFirst();
    return (row?.maxOrder ?? 0) + 1;
  },

  async insertItem(db: Executor, v: ItemInsert): Promise<number> {
    const row = await db.insertInto('quotationItem').values(v).returning('id').executeTakeFirstOrThrow();
    return row.id;
  },

  async updateItem(db: Executor, itemId: number, v: ItemUpdate): Promise<void> {
    const values = compact(v);
    if (hasKeys(values)) await db.updateTable('quotationItem').set(values).where('id', '=', itemId).execute();
  },

  /** Tắt "FOC NCC giảm giá bán": SL tính bán của dòng dịch vụ trở lại bằng SL. */
  async resetServiceSaleQuantities(db: Executor, quotationId: number): Promise<void> {
    await db
      .updateTable('quotationItem')
      .set((eb) => ({ saleQuantity: eb.ref('quantity') }))
      .where('quotationId', '=', quotationId)
      .where('itemType', '=', 'SERVICE')
      .execute();
  },

  async deleteItem(db: Executor, quotationId: number, itemId: number): Promise<boolean> {
    // Remove memberships while both parents still exist: guard_quote_child validates them
    // on DELETE too, so relying on FK cascade after deleting the item rejects valid A/B rows.
    // The service runs both statements in the same transaction (including deferred checks).
    await db
      .deleteFrom('quotationOptionItem')
      .where('quotationItemId', 'in', (eb) =>
        eb
          .selectFrom('quotationItem')
          .select('id')
          .where('id', '=', itemId)
          .where('quotationId', '=', quotationId),
      )
      .execute();
    const res = await db
      .deleteFrom('quotationItem')
      .where('id', '=', itemId)
      .where('quotationId', '=', quotationId)
      .executeTakeFirst();
    return res.numDeletedRows > 0n;
  },

  // ---- Phương án ----
  listOptions: (db: Executor, quotationId: number) =>
    db
      .selectFrom('quotationOption')
      .selectAll()
      .where('quotationId', '=', quotationId)
      .orderBy('code')
      .execute(),

  findOption: (db: Executor, quotationId: number, optionId: number) =>
    db
      .selectFrom('quotationOption')
      .selectAll()
      .where('id', '=', optionId)
      .where('quotationId', '=', quotationId)
      .executeTakeFirst(),

  insertOption: (db: Executor, v: Insertable<DB['quotationOption']>) =>
    db.insertInto('quotationOption').values(v).returningAll().executeTakeFirstOrThrow(),

  /** Bỏ chọn mọi phương án khác (index duy nhất: mỗi báo giá chỉ 1 phương án được chọn). */
  async unselectOtherOptions(db: Executor, quotationId: number, keepOptionId?: number) {
    let q = db
      .updateTable('quotationOption')
      .set({ isSelected: false })
      .where('quotationId', '=', quotationId)
      .where('isSelected', '=', true);
    if (keepOptionId !== undefined) q = q.where('id', '<>', keepOptionId);
    await q.execute();
  },

  async markOptionSelected(db: Executor, optionId: number) {
    await db.updateTable('quotationOption').set({ isSelected: true }).where('id', '=', optionId).execute();
  },

  listOptionItems: (db: Executor, quotationId: number) =>
    db
      .selectFrom('quotationOptionItem as oi')
      .innerJoin('quotationOption as o', 'o.id', 'oi.quotationOptionId')
      .select(['oi.quotationOptionId', 'oi.quotationItemId'])
      .where('o.quotationId', '=', quotationId)
      .execute(),

  async addOptionItems(db: Executor, rows: { quotationOptionId: number; quotationItemId: number }[]) {
    if (rows.length === 0) return;
    await db
      .insertInto('quotationOptionItem')
      .values(rows)
      .onConflict((oc) => oc.doNothing())
      .execute();
  },

  async replaceOptionItems(db: Executor, optionId: number, itemIds: number[]) {
    let del = db.deleteFrom('quotationOptionItem').where('quotationOptionId', '=', optionId);
    if (itemIds.length > 0) del = del.where('quotationItemId', 'not in', itemIds);
    await del.execute();
    await quotationItemsRepository.addOptionItems(
      db,
      itemIds.map((quotationItemId) => ({ quotationOptionId: optionId, quotationItemId })),
    );
  },

  // ---- Bậc số khách & điều khoản ----
  listPaxTiers: (db: Executor, quotationId: number) =>
    db
      .selectFrom('quotationPaxTier')
      .select(['minPayingGuests', 'maxPayingGuests'])
      .where('quotationId', '=', quotationId)
      .orderBy('minPayingGuests')
      .execute(),

  async replacePaxTiers(
    db: Executor,
    quotationId: number,
    tiers: { minPayingGuests: number; maxPayingGuests: number }[],
  ) {
    await db.deleteFrom('quotationPaxTier').where('quotationId', '=', quotationId).execute();
    if (tiers.length === 0) return;
    await db
      .insertInto('quotationPaxTier')
      .values(tiers.map((t) => ({ ...t, quotationId })))
      .execute();
  },

  listTerms: (db: Executor, quotationId: number) =>
    db
      .selectFrom('quotationTerm')
      .select(['termType', 'content', 'languageCode'])
      .where('quotationId', '=', quotationId)
      .orderBy('itemOrder')
      .execute(),

  async replaceTerms(
    db: Executor,
    quotationId: number,
    terms: { termType: string; content: string; languageCode: string }[],
  ) {
    await db.deleteFrom('quotationTerm').where('quotationId', '=', quotationId).execute();
    if (terms.length === 0) return;
    await db
      .insertInto('quotationTerm')
      .values(terms.map((t, i) => ({ ...t, quotationId, itemOrder: i + 1 })))
      .execute();
  },
};

export type QuotationItemsRepository = typeof quotationItemsRepository;
