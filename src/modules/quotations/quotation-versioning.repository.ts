import { sql } from 'kysely';
import type { Executor } from '../../db/database.js';

/** Cột được sao chép khi tạo phiên bản mới (không gồm id, quotation_id và cột sinh tự động). */
const ITEM_COPY_COLUMNS = [
  'tourItemId',
  'servicePriceId',
  'itemOrder',
  'name',
  'description',
  'itemType',
  'priceSource',
  'quantity',
  'unit',
  'occurrenceCount',
  'supplierFocQuantity',
  'costQuantity',
  'saleQuantity',
  'sourceUnitPrice',
  'sourceCurrencyCode',
  'conversionRate',
  'costUnitPrice',
  'unitPrice',
  'currencyCode',
  'isApplied',
  'baseCostUnitPrice',
  'markupPercent',
  'salePriceMode',
  'focMode',
  // E1-06: phụ thu phòng đơn theo dòng lưu trú (cột *_total là cột sinh tự động, không chép).
  'singleRoomCount',
  'singleSupplementCost',
  'singleSupplementPrice',
  'singleSupplementOverride',
  // FE #175: lựa chọn tương đương in kèm trên bản gửi khách.
  'alternatives',
] as const;

/** Sao chép dữ liệu con của báo giá sang phiên bản mới. */
export const quotationVersioningRepository = {
  /** Chạy trong transaction tạo phiên bản: dòng → phương án → nối dòng ↔ phương án → điều khoản → bậc khách. */
  async copyChildren(
    db: Executor,
    fromId: number,
    toId: number,
    tourItems?: Map<number, number>,
  ): Promise<void> {
    const target = sql.lit(toId);
    const tourItemId = tourItems?.size
      ? sql<number | null>`CASE tour_item_id ${sql.join(
          [...tourItems].map(([oldId, newId]) => sql`WHEN ${oldId} THEN ${newId}`),
          sql` `,
        )} ELSE tour_item_id END`
      : sql.ref('tourItemId');
    await db
      .insertInto('quotationItem')
      .columns(['quotationId', ...ITEM_COPY_COLUMNS])
      .expression((eb) =>
        eb
          .selectFrom('quotationItem')
          .select([
            target.as('quotationId'),
            ...ITEM_COPY_COLUMNS.map((c) => (c === 'tourItemId' ? tourItemId.as(c) : sql.ref(c).as(c))),
          ])
          .where('quotationId', '=', fromId),
      )
      .execute();

    await db
      .insertInto('quotationOption')
      .columns(['quotationId', 'code', 'name', 'isSelected'])
      .expression((eb) =>
        eb
          .selectFrom('quotationOption')
          .select([target.as('quotationId'), 'code', 'name', 'isSelected'])
          .where('quotationId', '=', fromId),
      )
      .execute();

    // Nối lại dòng ↔ phương án theo (mã phương án, thứ tự dòng) — đều duy nhất trong một báo giá.
    await db
      .insertInto('quotationOptionItem')
      .columns(['quotationOptionId', 'quotationItemId'])
      .expression((eb) =>
        eb
          .selectFrom('quotationOptionItem as oi')
          .innerJoin('quotationOption as oldO', 'oldO.id', 'oi.quotationOptionId')
          .innerJoin('quotationItem as oldI', 'oldI.id', 'oi.quotationItemId')
          .innerJoin('quotationOption as newO', (j) =>
            j.onRef('newO.code', '=', 'oldO.code').on('newO.quotationId', '=', toId),
          )
          .innerJoin('quotationItem as newI', (j) =>
            j.onRef('newI.itemOrder', '=', 'oldI.itemOrder').on('newI.quotationId', '=', toId),
          )
          .select(['newO.id as quotationOptionId', 'newI.id as quotationItemId'])
          .where('oldO.quotationId', '=', fromId),
      )
      .execute();

    await db
      .insertInto('quotationTerm')
      .columns(['quotationId', 'termType', 'content', 'languageCode', 'itemOrder'])
      .expression((eb) =>
        eb
          .selectFrom('quotationTerm')
          .select([target.as('quotationId'), 'termType', 'content', 'languageCode', 'itemOrder'])
          .where('quotationId', '=', fromId),
      )
      .execute();

    await db
      .insertInto('quotationPaxTier')
      .columns(['quotationId', 'minPayingGuests', 'maxPayingGuests'])
      .expression((eb) =>
        eb
          .selectFrom('quotationPaxTier')
          .select([target.as('quotationId'), 'minPayingGuests', 'maxPayingGuests'])
          .where('quotationId', '=', fromId),
      )
      .execute();
  },
};

export type QuotationVersioningRepository = typeof quotationVersioningRepository;
