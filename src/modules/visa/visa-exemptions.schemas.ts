import { z } from '../../docs/zod.js';

export const DOCUMENT_TYPES = ['BORDER_PASS', 'OTHER'] as const;

export const VisaExemptionSchema = z
  .object({
    id: z.number().int(),
    countryId: z.number().int(),
    administrativeAreaId: z.number().int(),
    administrativeAreaName: z.string(),
    /** null = áp dụng cho mọi quốc tịch. */
    nationalityCountryId: z.number().int().nullable(),
    nationalityCountryName: z.string().nullable(),
    documentType: z.enum(DOCUMENT_TYPES).openapi({ description: 'BORDER_PASS = sổ thông hành' }),
    maxStayDays: z.number().int().nullable(),
    note: z.string().nullable(),
    disabled: z.boolean(),
  })
  .openapi('VisaExemption');

export const VisaExemptionListQuerySchema = z.object({
  nationalityCountryId: z.coerce.number().int().positive().optional(),
  administrativeAreaId: z.coerce.number().int().positive().optional(),
  includeDisabled: z
    .enum(['true', 'false'])
    .optional()
    .transform((v) => v === 'true'),
});
export type VisaExemptionListQuery = z.output<typeof VisaExemptionListQuerySchema>;

const fields = z.object({
  administrativeAreaId: z.number().int().positive(),
  /** Bỏ trống hoặc null = mọi quốc tịch. */
  nationalityCountryId: z.number().int().positive().nullish(),
  documentType: z.enum(DOCUMENT_TYPES).default('BORDER_PASS'),
  maxStayDays: z.number().int().positive().nullish(),
  note: z.string().trim().max(300).nullish(),
});
export const CreateVisaExemptionBodySchema = fields.strict().openapi('CreateVisaExemptionBody');
export type CreateVisaExemptionBody = z.output<typeof CreateVisaExemptionBodySchema>;
export const UpdateVisaExemptionBodySchema = fields
  .omit({ administrativeAreaId: true, nationalityCountryId: true })
  .partial()
  .extend({ disabled: z.boolean().optional() })
  .strict()
  .openapi('UpdateVisaExemptionBody');
export type UpdateVisaExemptionBody = z.output<typeof UpdateVisaExemptionBodySchema>;

export const VisaRequirementsQuerySchema = z.object({
  nationalityCountryId: z.coerce.number().int().positive(),
  areaIds: z
    .string()
    .regex(/^\d+(,\d+)*$/, 'areaIds dạng 1,2,3')
    .transform((v) => [...new Set(v.split(',').map(Number))])
    .openapi({ description: 'ID khu vực hành chính của lịch trình, ngăn cách bằng dấu phẩy', example: '12,15' }),
});
export const VisaRequirementsSchema = z
  .object({
    visaRequired: z.boolean(),
    notExemptAreaIds: z.array(z.number().int()),
    exemptions: z.array(VisaExemptionSchema),
  })
  .openapi('VisaRequirements');
