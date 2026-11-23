import { z } from '../../docs/zod.js';

/** UC-Q08: gợi ý ngưỡng, giá mục tiêu và làm tròn giá/khách. Chỉ tính, không ghi DB. */

export const PriceTargetBodySchema = z
  .object({
    targetPricePerPerson: z
      .number()
      .positive()
      .optional()
      .openapi({ description: 'Giá bán/khách mong muốn (tiền báo giá)', example: 175 }),
    targetMarginPct: z
      .number()
      .min(0)
      .max(99.99)
      .optional()
      .openapi({
        description: '% lãi gộp mong muốn. Ưu tiên hơn giá mục tiêu nếu gửi cả hai',
        example: 18.5,
      }),
    roundTo: z
      .union([z.literal(1), z.literal(5), z.literal(10)])
      .optional()
      .openapi({ description: 'Làm tròn giá/khách lên bội số này; phần chênh cộng vào markup' }),
  })
  .refine(
    (b) => b.targetPricePerPerson !== undefined || b.targetMarginPct !== undefined || b.roundTo !== undefined,
    {
      message: 'Nhập giá mục tiêu, % lãi mong muốn hoặc mức làm tròn',
    },
  )
  .openapi('PriceTargetBody');
export type PriceTargetBody = z.output<typeof PriceTargetBodySchema>;

const SnapshotSchema = z.object({
  markupPercent: z.number(),
  pricePerPerson: z.number(),
  totalAmount: z.number(),
  marginPct: z.number(),
});

export const PriceTargetSchema = z
  .object({
    quotationId: z.number().int(),
    currencyCode: z.string(),
    feasible: z.boolean(),
    reason: z.enum(['BELOW_COST', 'UNREACHABLE', 'NOTHING_TO_ADJUST']).nullable().openapi({
      description:
        'BELOW_COST: giá mục tiêu thấp hơn giá vốn; UNREACHABLE: markup tối đa vẫn không đạt; NOTHING_TO_ADJUST: mọi dòng đều giá nhập tay/markup theo quy tắc riêng',
    }),
    current: SnapshotSchema,
    proposed: SnapshotSchema.openapi({
      description: 'Markup áp dụng cho các dòng giá bán tự động; áp dụng bằng PATCH markupPercent',
    }),
    requestedPricePerPerson: z.number().openapi({ description: 'Mục tiêu sau khi làm tròn lên (nếu có)' }),
    roundingAdded: z.number().openapi({ description: 'Phần cộng thêm do làm tròn lên bội số' }),
    roundTo: z.number().nullable(),
    fixedItemCount: z.number().int().openapi({
      description: 'Dòng không đổi theo markup báo giá (giá bán nhập tay hoặc quy tắc MARKUP riêng)',
    }),
    adjustableItemCount: z.number().int(),
    warnings: z.array(z.object({ code: z.string(), message: z.string() })),
  })
  .openapi('PriceTarget');

export const PriceSuggestionsSchema = z
  .object({
    quotationId: z.number().int(),
    currencyCode: z.string(),
    pricePerPerson: z.number(),
    suggestions: z.array(
      z.object({
        kind: z.enum(['ADD_GUESTS', 'SHIFT_DATE']),
        title: z.string(),
        detail: z.string(),
        change: z
          .object({
            payingGuestCount: z.number().int().optional(),
            startDate: z.string().optional(),
            endDate: z.string().optional(),
          })
          .openapi({ description: 'Giá trị header cần PATCH để áp dụng gợi ý' }),
        pricePerPerson: z.object({ from: z.number(), to: z.number() }),
        savingPerPerson: z.number(),
        totalAmount: z.object({ from: z.number(), to: z.number() }),
        reasons: z.array(
          z.object({
            ruleId: z.number().int(),
            ruleName: z.string(),
            kind: z.enum(['SURCHARGE', 'DISCOUNT', 'FOC']),
            effect: z.enum(['GAINED', 'LOST']),
            valueText: z.string(),
          }),
        ),
      }),
    ),
    note: z.string().openapi({
      description:
        'Ước tính theo số lượng dịch vụ hiện có, chưa tính chi phí cho khách thêm hoặc hiệu lực giá ở ngày mới',
    }),
  })
  .openapi('PriceSuggestions');
