import type { Executor } from '../../db/database.js';

/** Dự toán (bản chốt từ báo giá — `generate_cost_estimate`). Chỉ đọc: ghi qua hàm DB ở module quotations. */
export const costEstimatesRepository = {
  findHeader: (db: Executor, quotationId: number, estimateId: number) =>
    db
      .selectFrom('costEstimate as e')
      .innerJoin('quotation as q', 'q.id', 'e.quotationId')
      .innerJoin('vCostEstimateSummary as s', 's.id', 'e.id')
      .leftJoin('quotationOption as o', 'o.id', 'e.quotationOptionId')
      .select([
        'e.id',
        'e.estimateNumber',
        'e.versionNumber',
        'e.quotationId',
        'q.quotationNumber',
        'q.versionNumber as quotationVersionNumber',
        'e.quotationOptionId',
        'o.code as optionCode',
        'o.name as optionName',
        'e.payingGuestCount',
        'e.focGuestCount',
        'e.currencyCode',
        'e.exchangeRateBaseCurrency',
        'e.exchangeRate',
        'e.createdAt',
        's.estimatedReceipts',
        's.estimatedCost',
        's.estimatedDifference',
      ])
      .where('e.id', '=', estimateId)
      .where('e.quotationId', '=', quotationId)
      .executeTakeFirst(),

  listLines: (db: Executor, estimateId: number) =>
    db
      .selectFrom('costEstimateLine as l')
      .innerJoin('estimateCategory as c', 'c.id', 'l.estimateCategoryId')
      .innerJoin('quotationItem as qi', 'qi.id', 'l.quotationItemId')
      .leftJoin('tourItem as ti', 'ti.id', 'qi.tourItemId')
      .leftJoin('tourDay as td', 'td.id', 'ti.tourDayId')
      .select([
        'l.id',
        'l.quotationItemId',
        'td.dayNumber',
        'l.description',
        'c.code as categoryCode',
        'c.name as categoryName',
        'l.quantity',
        'l.occurrenceCount',
        'l.unit',
        'l.unitPrice',
        'l.currencyCode',
        'l.totalAmount',
      ])
      .where('l.costEstimateId', '=', estimateId)
      .orderBy('td.dayNumber')
      .orderBy('qi.itemOrder')
      .execute(),
};

export type CostEstimatesRepository = typeof costEstimatesRepository;
