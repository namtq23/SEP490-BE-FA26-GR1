import { z } from '../../docs/zod.js';
import { isoDate } from '../../docs/common.schemas.js';
export const QuoteFromTourSchema = z.strictObject({
  partnerAgentId: z.number().int().positive(),
  marketSegmentId: z.number().int().positive(),
  startDate: isoDate(),
  validUntil: isoDate(),
  payingGuestCount: z.number().int().min(1).max(10000),
  focGuestCount: z.number().int().min(0).max(10000),
  currencyCode: z.literal('USD'),
  exchangeRate: z.number().positive(),
  markupPercent: z.number().min(0).max(999),
  singleRoomSupplement: z.number().min(0).nullable(),
  isNoShopping: z.boolean(),
  flightInfo: z.string().trim().max(1000).default(''),
  items: z
    .array(
      z
        .strictObject({
          tourItemId: z.number().int().positive(),
          quantity: z.number().positive().max(9999999999.99),
          unit: z.string().trim().min(1).max(50),
          occurrenceCount: z.number().positive().max(1000).default(1),
          supplierFocQuantity: z.number().min(0).default(0),
          servicePriceId: z.number().int().positive().nullable().default(null),
        })
        .refine((v) => v.supplierFocQuantity <= v.quantity, 'FOC không vượt số lượng.'),
    )
    .max(6000),
});
export type QuoteFromTour = z.infer<typeof QuoteFromTourSchema>;
