import { z } from '../../docs/zod.js';

export const EstimateParamsSchema = z.object({
  id: z.coerce.number().int().positive().openapi({ description: 'Id báo giá' }),
  estimateId: z.coerce.number().int().positive(),
});

const LineSchema = z
  .object({
    id: z.number().int(),
    quotationItemId: z.number().int(),
    dayNumber: z.number().int().nullable(),
    description: z.string(),
    categoryCode: z.string(),
    categoryName: z.string(),
    supplierId: z.number().int().nullable(),
    supplierName: z.string().nullable(),
    quantity: z.number(),
    occurrenceCount: z.number(),
    unit: z.string(),
    unitPrice: z.number(),
    currencyCode: z.string(),
    totalAmount: z.number(),
  })
  .openapi('CostEstimateLine');

/** UC-Q06: dự toán đầy đủ — đầu dự toán, dòng chi phí theo NCC và tổng thu/chi/chênh lệch. */
export const CostEstimateDetailSchema = z
  .object({
    id: z.number().int(),
    estimateNumber: z.string(),
    versionNumber: z.number().int(),
    quotationId: z.number().int(),
    quotationNumber: z.string(),
    quotationVersionNumber: z.number().int(),
    quotationOptionId: z.number().int().nullable(),
    optionCode: z.string().nullable(),
    optionName: z.string().nullable(),
    payingGuestCount: z.number().int(),
    focGuestCount: z.number().int(),
    currencyCode: z.string(),
    exchangeRateBaseCurrency: z.string(),
    exchangeRate: z.number(),
    createdAt: z.string(),
    estimatedReceipts: z.number(),
    estimatedCost: z.number(),
    estimatedDifference: z.number(),
    lines: z.array(LineSchema),
  })
  .openapi('CostEstimateDetail');
