import { isoDate, money } from '../../docs/common.schemas.js';
import { z } from '../../docs/zod.js';

/** Hợp đồng endpoint giá theo quy tắc (docs/specs/spec-be-rul/endpoints.md). */

const Mode = z.enum(['AUTO', 'MANUAL']);

export const PricingAdjustmentSchema = z
  .object({
    ruleId: z.number().int(),
    ruleCode: z.string(),
    ruleName: z.string(),
    kind: z.enum(['SURCHARGE', 'DISCOUNT', 'FOC', 'MARKUP']),
    source: z.enum(['SUPPLIER', 'GENERAL']),
    value: z
      .object({ mode: z.enum(['PERCENT', 'AMOUNT']), amount: z.number(), currency: z.string().nullable() })
      .nullable(),
    focPolicy: z.object({ paid: z.number().int(), free: z.number().int() }).nullable(),
    serviceDates: z.array(z.string()),
    hitOccurrences: z.number(),
    unitDelta: z.number().nullable(),
    totalDelta: z.number().nullable(),
    focQuantity: z.number().nullable(),
    isEnabled: z.boolean(),
    disabledReason: z.string().nullable(),
    decidedBy: z.number().int().nullable(),
    decidedAt: z.string().nullable(),
  })
  .openapi('PricingAdjustment');

export const PricingItemSchema = z
  .object({
    itemId: z.number().int(),
    evaluated: z.boolean(),
    serviceDates: z.array(z.string()),
    net: z
      .object({ amount: z.number(), currencyCode: z.string(), conversionRate: z.number().nullable() })
      .nullable(),
    baseCostUnitPrice: z.number(),
    quantity: z.number(),
    supplierFocQuantity: z.number(),
    focMode: Mode,
    focSource: z.enum(['PRICE', 'RULE', 'MANUAL', 'NONE']),
    costQuantity: z.number(),
    occurrenceCount: z.number(),
    adjustments: z.array(PricingAdjustmentSchema),
    costUnitPrice: z.number(),
    markup: z.object({
      percent: z.number().nullable(),
      source: z.enum(['RULE', 'QUOTATION', 'MANUAL']),
      ruleId: z.number().int().nullable(),
    }),
    salePriceMode: Mode,
    unitPrice: z.number(),
    costTotalAmount: z.number(),
    totalAmount: z.number(),
    included: z.boolean(),
  })
  .openapi('PricingItem');

const TotalsSchema = z
  .object({
    baseCostAmount: z.number(),
    adjustmentAmount: z.number(),
    totalCostAmount: z.number(),
    totalAmount: z.number(),
    grossMarginAmount: z.number(),
    marginPct: z.number(),
    pricePerPerson: z.number(),
    costPerPerson: z.number(),
  })
  .openapi('PricingTotals');

const WarningSchema = z
  .object({
    code: z.string(),
    message: z.string(),
    itemId: z.number().int().optional(),
    ruleId: z.number().int().optional(),
    data: z.record(z.string(), z.number().nullable()).optional(),
  })
  .openapi('PricingWarning');

const SingleSupplementSchema = z
  .object({
    auto: z.number().openapi({
      description:
        'Tự tính cho phương án đang chọn: Σ phụ thu phòng đơn các đêm của khách sạn × (1 + markup), theo tiền báo giá',
    }),
    manual: z
      .number()
      .nullable()
      .openapi({ description: 'Sale nhập tay (PATCH singleRoomSupplement); null = dùng số tự tính' }),
    effective: z.number().openapi({ description: 'Số áp dụng = manual nếu có, không thì auto' }),
    source: z.enum(['AUTO', 'MANUAL', 'LOCKED']).openapi({
      description: 'LOCKED: báo giá đã gửi, số đã chốt lúc gửi',
    }),
    byOption: z.array(
      z.object({
        optionId: z.number().int(),
        code: z.string(),
        isSelected: z.boolean(),
        auto: z.number(),
      }),
    ),
  })
  .openapi('SingleSupplement');

export const QuotationPricingSchema = z
  .object({
    quotationId: z.number().int(),
    currencyCode: z.string(),
    pricingDate: z.string(),
    marginFloorPct: z.number().nullable(),
    items: z.array(PricingItemSchema),
    totals: TotalsSchema,
    singleSupplement: SingleSupplementSchema,
    rules: z.array(
      z.object({
        ruleId: z.number().int(),
        ruleCode: z.string(),
        ruleName: z.string(),
        kind: z.string(),
        itemIds: z.array(z.number().int()),
        totalDelta: z.number(),
        state: z.enum(['ON', 'OFF', 'PARTIAL']),
      }),
    ),
    warnings: z.array(WarningSchema),
    drift: z.array(
      z.object({
        itemId: z.number().int(),
        reason: z.enum(['RULE_ADDED', 'RULE_CHANGED', 'RULE_REMOVED']),
        ruleId: z.number().int().nullable(),
        storedCostUnitPrice: z.number(),
        freshCostUnitPrice: z.number(),
      }),
    ),
  })
  .openapi('QuotationPricing');

const fromTo = z.object({ from: z.number(), to: z.number() });

export const HeaderOverrideSchema = z.object({
  startDate: isoDate().optional(),
  payingGuestCount: z.number().int().positive().optional(),
  focGuestCount: z.number().int().min(0).optional(),
  marketSegmentId: z.number().int().positive().optional(),
  markupPercent: z.number().min(0).optional(),
});

export const PricingPreviewBodySchema = HeaderOverrideSchema.extend({
  items: z
    .array(
      z.object({
        itemId: z.number().int().positive(),
        servicePriceId: z.number().int().positive().optional(),
        quantity: z.number().positive().optional(),
        occurrenceCount: z.number().positive().optional(),
        unitPrice: money().optional(),
        salePriceMode: Mode.optional(),
      }),
    )
    .max(200)
    .default([]),
  disabledRules: z
    .array(
      z.object({
        ruleId: z.number().int().positive(),
        itemIds: z.array(z.number().int().positive()).optional(),
      }),
    )
    .max(50)
    .default([]),
}).openapi('PricingPreviewBody');
export type PricingPreviewBody = z.output<typeof PricingPreviewBodySchema>;

export const PricingPreviewSchema = QuotationPricingSchema.omit({ drift: true, singleSupplement: true })
  .extend({
    compare: z.object({
      pricePerPerson: fromTo,
      marginPct: fromTo,
      totalAmount: fromTo,
      changedItemIds: z.array(z.number().int()),
    }),
  })
  .openapi('PricingPreview');

export const PricingCalendarBodySchema = HeaderOverrideSchema.omit({ startDate: true })
  .extend({ startDates: z.array(isoDate()).min(1).max(31) })
  .openapi('PricingCalendarBody');
export type PricingCalendarBody = z.output<typeof PricingCalendarBodySchema>;

export const PricingCalendarSchema = z
  .object({
    days: z.array(
      z.object({
        startDate: z.string(),
        pricePerPerson: z.number(),
        marginPct: z.number(),
        totalAmount: z.number(),
        totalCostAmount: z.number(),
        warningCodes: z.array(z.string()),
      }),
    ),
  })
  .openapi('PricingCalendar');

export const PaxTiersSchema = z
  .object({
    quotationId: z.number().int(),
    currencyCode: z.string(),
    usingDefaultTiers: z
      .boolean()
      .openapi({ description: 'Báo giá chưa đặt bậc: dùng 10–14/15–19/20–24/25–29' }),
    marginFloorPct: z.number().nullable(),
    options: z.array(z.object({ code: z.string(), name: z.string(), isSelected: z.boolean() })),
    tiers: z.array(
      z.object({
        min: z.number().int(),
        max: z.number().int(),
        paying: z.number().int(),
        foc: z.number().int(),
        cells: z.array(
          z.object({
            code: z.string(),
            pricePerPerson: z.number(),
            marginPct: z.number(),
            totalAmount: z.number(),
            belowFloor: z.boolean(),
          }),
        ),
        notes: z.array(
          z.object({
            code: z.enum(['VEHICLE_RESIZED', 'VEHICLE_OVER_CAPACITY', 'VEHICLE_NO_SMALLER']),
            itemId: z.number().int(),
            dayNumber: z.number().int().nullable(),
            tone: z.enum(['info', 'warning']),
            message: z.string(),
          }),
        ),
      }),
    ),
  })
  .openapi('QuotationPaxTierPricing');

export const RepriceBodySchema = z
  .object({ itemIds: z.array(z.number().int().positive()).max(500).optional() })
  .openapi('RepriceBody');

export const RuleDecisionBodySchema = z
  .object({
    enabled: z.boolean(),
    reason: z.string().trim().max(300).optional(),
  })
  .refine((b) => b.enabled || !!b.reason, { path: ['reason'], message: 'Nhập lý do bỏ áp quy tắc' })
  .openapi('RuleDecisionBody');
export type RuleDecisionBody = z.output<typeof RuleDecisionBodySchema>;

export const ItemRuleParamsSchema = z.object({
  id: z.coerce.number().int().positive(),
  itemId: z.coerce.number().int().positive(),
  ruleId: z.coerce.number().int().positive(),
});
export const QuotationRuleParamsSchema = z.object({
  id: z.coerce.number().int().positive(),
  ruleId: z.coerce.number().int().positive(),
});
