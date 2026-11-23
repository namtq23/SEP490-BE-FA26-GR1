import { isoDate, ServiceCategorySchema } from '../../docs/common.schemas.js';
import { z } from '../../docs/zod.js';

/** UC-K01: giá thực (sau quy tắc giá) của các ô Kho giá theo ngày dùng, phân khúc, cỡ đoàn. */
export const PriceEffectiveBodySchema = z
  .object({
    priceIds: z
      .array(z.number().int().positive())
      .min(1)
      .max(100)
      .openapi({ description: 'Id ô giá trong Kho giá', example: [101, 102] }),
    startDate: isoDate().openapi({ description: 'Ngày đi (ngày dùng đầu tiên)' }),
    nights: z
      .number()
      .int()
      .min(1)
      .max(60)
      .default(1)
      .openapi({ description: 'Số đêm khách sạn; dịch vụ khác tính một lần', example: 2 }),
    marketSegmentId: z.number().int().positive().optional().openapi({ description: 'Phân khúc thị trường' }),
    payingGuestCount: z
      .number()
      .int()
      .min(1)
      .max(1000)
      .default(1)
      .openapi({ description: 'Số khách trả tiền (điều kiện cỡ đoàn của quy tắc)', example: 31 }),
  })
  .openapi('PriceEffectiveBody');
export type PriceEffectiveBody = z.output<typeof PriceEffectiveBodySchema>;

const AdjustmentSchema = z.object({
  ruleId: z.number().int(),
  ruleCode: z.string(),
  ruleName: z.string(),
  kind: z.enum(['SURCHARGE', 'DISCOUNT', 'FOC']),
  valueMode: z.enum(['PERCENT', 'AMOUNT']).nullable(),
  valueAmount: z.number().nullable(),
  unitDelta: z
    .number()
    .nullable()
    .openapi({ description: 'Chênh lệch trên một đơn vị giá (tiền của ô giá)' }),
  hitOccurrences: z.number().openapi({ description: 'Số đêm/lần dùng trúng quy tắc' }),
  serviceDates: z.array(z.string()),
});

export const PriceEffectiveSchema = z
  .object({
    context: z.object({
      startDate: z.string(),
      nights: z.number().int(),
      marketSegmentId: z.number().int().nullable(),
      payingGuestCount: z.number().int(),
    }),
    items: z.array(
      z.object({
        priceId: z.number().int(),
        serviceCategory: ServiceCategorySchema,
        currencyCode: z.string(),
        netPrice: z.number().nullable(),
        effectiveUnitPrice: z.number().openapi({
          description: 'Giá vốn sau quy tắc trên một đơn vị giá (bình quân theo số đêm), tiền của ô giá',
        }),
        adjustmentTotal: z.number().openapi({ description: 'effectiveUnitPrice − netPrice' }),
        adjustments: z.array(AdjustmentSchema),
        warnings: z.array(z.string()),
      }),
    ),
    missingPriceIds: z.array(z.number().int()).openapi({
      description: 'Id không có trong Kho giá hoặc ngoài phạm vi bộ phận của người gọi',
    }),
  })
  .openapi('PriceEffective');
