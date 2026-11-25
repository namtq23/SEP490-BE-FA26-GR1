import { isoDate, ServiceCategorySchema } from '../../docs/common.schemas.js';
import { z } from '../../docs/zod.js';

/** Loại quy tắc là danh sách cố định (spec quy-tac-gia §2) — khớp CHECK của bảng pricing_rule. */
export const RULE_KINDS = ['SURCHARGE', 'DISCOUNT', 'FOC', 'MARKUP', 'MIN_STAY'] as const;
export const RuleKindSchema = z.enum(RULE_KINDS).openapi('PricingRuleKind');
export const RuleStatusSchema = z.enum(['ACTIVE', 'PAUSED']).openapi('PricingRuleStatus');

export const CONDITION_ATTRIBUTES = [
  'star_tier',
  'segment',
  'season',
  'region',
  'weekday',
  'group_size',
  'nights',
  'days_before',
  'event',
] as const;
/** Thuộc tính chỉ nhận toán tử `in` (chọn danh sách); còn lại là số so sánh được. */
const LIST_ATTRIBUTES = new Set(['star_tier', 'segment', 'season', 'region', 'weekday', 'event']);

export const RuleValueSchema = z
  .object({
    mode: z.enum(['PERCENT', 'AMOUNT']),
    /** Số có dấu: giảm giá âm, phụ thu dương. */
    amount: z.number().openapi({ example: -10 }),
    currency: z.enum(['VND', 'USD']).nullish(),
  })
  .openapi('PricingRuleValue');

export const RuleConditionSchema = z
  .object({
    attribute: z.enum(CONDITION_ATTRIBUTES),
    operator: z.enum(['in', 'gte', 'lte', 'between']),
    /** Với `in`: id (chuỗi) hạng sao / phân khúc / mùa / khu vực / sự kiện, hoặc thứ "0".."6". */
    values: z.array(z.string().trim().min(1)).min(1).max(50).optional(),
    value: z.number().optional(),
    max: z.number().optional(),
  })
  .superRefine((c, ctx) => {
    const isList = LIST_ATTRIBUTES.has(c.attribute);
    if (isList !== (c.operator === 'in'))
      ctx.addIssue({
        code: 'custom',
        path: ['operator'],
        message: `Toán tử không hợp lệ cho ${c.attribute}`,
      });
    if (c.operator === 'in' && !c.values)
      ctx.addIssue({ code: 'custom', path: ['values'], message: 'Chọn ít nhất 1 giá trị' });
    if (c.operator !== 'in' && c.value === undefined)
      ctx.addIssue({ code: 'custom', path: ['value'], message: 'Nhập giá trị điều kiện' });
    if (c.operator === 'between' && (c.max === undefined || (c.value ?? 0) > c.max))
      ctx.addIssue({ code: 'custom', path: ['max'], message: 'Cận trên phải ≥ cận dưới' });
  })
  .openapi('PricingRuleCondition');

const FocPolicySchema = z.object({ paid: z.number().int().positive(), free: z.number().int().positive() });
const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .nullish()
    .transform((v) => (v ? v : null));

const ruleFields = z.object({
  name: z.string().trim().min(1).max(150).openapi({ example: 'Ưu đãi đoàn từ 20 khách' }),
  kind: RuleKindSchema,
  serviceCategories: z.array(ServiceCategorySchema).min(1).max(5),
  value: RuleValueSchema.nullish().transform((v) => v ?? null),
  focPolicy: FocPolicySchema.nullish().transform((v) => v ?? null),
  minNights: z
    .number()
    .int()
    .positive()
    .nullish()
    .transform((v) => v ?? null),
  conditions: z.array(RuleConditionSchema).max(20).default([]),
  validFrom: isoDate(),
  validTo: isoDate(),
  status: RuleStatusSchema.default('ACTIVE'),
  note: optionalText(300),
});

type RuleFields = z.output<typeof ruleFields>;

/** Giá trị bắt buộc theo loại + dấu của số (khớp CHECK DB, báo lỗi theo trường cho form). */
function checkByKind(v: RuleFields, ctx: z.RefinementCtx) {
  const issue = (path: string, message: string) => ctx.addIssue({ code: 'custom', path: [path], message });
  if (v.validFrom > v.validTo) issue('validTo', 'Ngày kết thúc phải sau ngày bắt đầu');
  if (v.kind === 'FOC') {
    if (!v.focPolicy) issue('focPolicy', 'Nhập chính sách FOC (số trả / số miễn)');
    return;
  }
  if (v.kind === 'MIN_STAY') {
    if (!v.minNights) issue('minNights', 'Nhập số đêm tối thiểu');
    return;
  }
  if (!v.value) return issue('value', 'Nhập giá trị điều chỉnh');
  if (v.value.amount === 0) issue('value', 'Giá trị điều chỉnh phải khác 0');
  if (v.kind === 'DISCOUNT' && v.value.amount > 0) issue('value', 'Giảm giá phải là số âm');
  if (v.kind === 'SURCHARGE' && v.value.amount < 0) issue('value', 'Phụ thu phải là số dương');
  if (v.kind === 'MARKUP' && v.value.mode !== 'PERCENT') issue('value', 'Markup chỉ tính theo %');
  if (v.value.mode === 'AMOUNT' && !v.value.currency) issue('value', 'Chọn tiền tệ cho số tiền');
}

/** Body tạo/sửa quy tắc chung (PATCH gửi lại toàn bộ — điều kiện được thay mới). */
export const RuleBodySchema = ruleFields.superRefine(checkByKind).openapi('PricingRuleBody');
export type RuleBody = z.output<typeof RuleBodySchema>;

/** Quy tắc riêng NCC/KS: thêm NCC (bắt buộc) và căn cứ. */
export const ExceptionBodySchema = ruleFields
  .extend({
    supplierId: z.number().int().positive(),
    documentRef: optionalText(150),
  })
  .superRefine(checkByKind)
  // Markup là biên lợi nhuận của BBK trên giá bán, không phải điều khoản của nhà cung cấp.
  .refine((v) => v.kind !== 'MARKUP', {
    path: ['kind'],
    message: 'Ngoại lệ nhà cung cấp không có loại Markup',
  })
  .openapi('PricingRuleExceptionBody');
export type ExceptionBody = z.output<typeof ExceptionBodySchema>;

export const RuleStatusBodySchema = z.object({ status: RuleStatusSchema }).openapi('PricingRuleStatusBody');
export type RuleStatusBody = z.output<typeof RuleStatusBodySchema>;

export const RuleListQuerySchema = z.object({
  serviceCategory: ServiceCategorySchema.optional(),
  status: RuleStatusSchema.optional(),
  supplierId: z.coerce
    .number()
    .int()
    .positive()
    .optional()
    .openapi({ description: 'Chỉ với /rule-exceptions' }),
});
export type RuleListQuery = z.output<typeof RuleListQuerySchema>;

export const RuleSchema = z
  .object({
    id: z.number().int(),
    code: z.string(),
    name: z.string(),
    kind: RuleKindSchema,
    serviceCategories: z.array(ServiceCategorySchema),
    supplierId: z.number().int().nullable(),
    value: RuleValueSchema.nullable(),
    focPolicy: FocPolicySchema.nullable(),
    minNights: z.number().int().nullable(),
    conditions: z.array(RuleConditionSchema),
    validFrom: isoDate(),
    validTo: isoDate(),
    status: RuleStatusSchema,
    documentRef: z.string().nullable(),
    note: z.string().nullable(),
    createdBy: z.number().int(),
    createdAt: z.string(),
    updatedAt: z.string(),
  })
  .openapi('PricingRule');
export type RuleDto = z.output<typeof RuleSchema>;

/** `GET /rules/:id/quotations` — báo giá đang có dòng điều chỉnh từ quy tắc. */
export const RuleQuotationsSchema = z
  .object({
    quotations: z.array(
      z.object({
        id: z.number().int(),
        quotationNumber: z.string(),
        versionNumber: z.number().int(),
        status: z.string(),
        startDate: isoDate(),
        endDate: isoDate(),
        partnerName: z.string(),
        tourName: z.string().nullable(),
        currencyCode: z.string(),
        itemCount: z.number().int(),
        enabled: z.boolean().openapi({ description: 'Còn ít nhất một dòng đang bật quy tắc' }),
        totalDelta: z.number().nullable().openapi({ description: 'Tổng điều chỉnh của các dòng đang bật' }),
      }),
    ),
    hiddenDrafts: z
      .number()
      .int()
      .openapi({ description: 'Bản nháp/sẵn sàng của Sale khác — không lộ chi tiết (issue #110)' }),
    inactive: z.number().int().openapi({
      description: 'Báo giá đã huỷ / lưu trữ hoặc phiên bản cũ đã bị thay — chỉ đếm (vẫn chặn xoá quy tắc)',
    }),
  })
  .openapi('PricingRuleQuotations');

/** `GET /price-sheets/:id/rules` — quy tắc áp cho một bảng giá (spec quy-tac-gia §6). */
export const SheetRulesSchema = z
  .object({
    context: z.object({
      supplierId: z.number().int(),
      starTierIds: z.array(z.number().int()),
      seasonId: z.number().int(),
      regionId: z.number().int().nullable(),
      segmentIds: z.array(z.number().int()).openapi({ description: 'Phân khúc có ít nhất một ô giá' }),
      periodFrom: isoDate(),
      periodTo: isoDate(),
    }),
    rules: z.array(
      z.object({
        rule: RuleSchema,
        source: z.enum(['SUPPLIER', 'GENERAL']),
        segmentIds: z.array(z.number().int()),
        pendingConditions: z.array(RuleConditionSchema),
      }),
    ),
  })
  .openapi('PriceSheetRules');
