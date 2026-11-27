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
  /** Bỏ qua (client cũ còn gửi): tỷ giá lấy theo kỳ Tổng quản cấu hình vào ngày lập báo giá. */
  exchangeRate: z.number().positive().optional(),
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

export const PricePreviewQuerySchema = z.object({
  startDate: isoDate(),
  marketSegmentId: z.coerce.number().int().positive(),
  // Gợi ý số lượng theo đoàn: chỉ tính khi có đủ hai số khách (trả tiền + FOC).
  payingGuestCount: z.coerce.number().int().min(1).max(10000).optional(),
  focGuestCount: z.coerce.number().int().min(0).max(10000).optional(),
});
export type PricePreviewQuery = z.infer<typeof PricePreviewQuerySchema>;
export const PricePreviewSchema = z.array(
  z.object({
    tourItemId: z.number().int(),
    dayNumber: z.number().int(),
    date: z.string(),
    status: z.enum(['PRICED', 'NO_LINK', 'NO_PRICE', 'MULTIPLE', 'INCOMPLETE']),
    price: z
      .object({
        id: z.number().int(),
        netPrice: z.number(),
        currencyCode: z.string(),
        pricingUnit: z.string(),
        supplierName: z.string().nullable(),
      })
      .nullable(),
    // Số lượng gợi ý theo đoàn; null khi thiếu số khách hoặc không gợi ý được (đơn vị lạ, xe chưa có giá…).
    suggestion: z
      .object({
        // quantity null = không gợi ý được cho dòng này — seller tự nhập.
        quantity: z.number().positive().nullable(),
        reason: z.string(),
        vehicle: z
          .object({
            seats: z.number().int(),
            neededSeats: z.number().int(),
          })
          .nullable(),
      })
      .nullable(),
  }),
);
