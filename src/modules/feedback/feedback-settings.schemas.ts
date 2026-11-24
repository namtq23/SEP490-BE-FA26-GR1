import { z } from '../../docs/zod.js';
import { FeedbackSourceSchema } from './feedback.schemas.js';

const name = z.string().trim().min(1).max(150);

export const FeedbackCriterionSchema = z
  .object({
    id: z.number().int(),
    code: z.string(),
    nameVi: z.string(),
    nameEn: z.string(),
    nameZh: z.string(),
    sortOrder: z.number().int(),
    isActive: z.boolean(),
  })
  .openapi('FeedbackCriterion');

export const CreateFeedbackCriterionBodySchema = z
  .object({
    code: z
      .string()
      .trim()
      .toUpperCase()
      .regex(/^[A-Z][A-Z0-9_]{1,29}$/, 'Mã gồm chữ hoa, số, gạch dưới; bắt đầu bằng chữ (vd SHOPPING)')
      .openapi({ example: 'SHOPPING' }),
    nameVi: name.openapi({ example: 'Điểm mua sắm' }),
    nameEn: name.openapi({ example: 'Shopping stops' }),
    nameZh: name.openapi({ example: '购物点' }),
  })
  .openapi('CreateFeedbackCriterionBody');
export type CreateFeedbackCriterionBody = z.output<typeof CreateFeedbackCriterionBodySchema>;

/** Không có `code`: mã cố định sau khi tạo vì điểm đã nhập lưu theo mã. */
export const UpdateFeedbackCriterionBodySchema = z
  .object({ nameVi: name, nameEn: name, nameZh: name, isActive: z.boolean() })
  .partial()
  .refine((b) => Object.keys(b).length > 0, 'Không có gì để cập nhật')
  .openapi('UpdateFeedbackCriterionBody');
export type UpdateFeedbackCriterionBody = z.output<typeof UpdateFeedbackCriterionBodySchema>;

export const ReorderFeedbackCriteriaBodySchema = z
  .object({ ids: z.array(z.number().int().positive()).min(1).max(100) })
  .openapi('ReorderFeedbackCriteriaBody');

const httpUrl = z
  .string()
  .trim()
  .max(2000)
  .regex(/^https?:\/\//i, 'Link phải bắt đầu bằng http:// hoặc https://');

export const FeedbackFormSchema = z
  .object({
    source: FeedbackSourceSchema,
    formUrl: z.string(),
    prefillUrl: z.string().nullable(),
    updatedAt: z.string(),
  })
  .openapi('FeedbackForm');

export const SaveFeedbackFormBodySchema = z
  .object({
    formUrl: httpUrl.openapi({ example: 'https://forms.gle/abc123' }),
    prefillUrl: httpUrl
      .refine((v) => v.includes('MATOUR'), 'Link điền sẵn phải chứa chữ MATOUR ở chỗ mã tour')
      .nullable()
      .default(null)
      .openapi({ example: 'https://docs.google.com/forms/d/e/xxx/viewform?usp=pp_url&entry.123=MATOUR' }),
  })
  .openapi('SaveFeedbackFormBody');
export type SaveFeedbackFormBody = z.output<typeof SaveFeedbackFormBodySchema>;

export const FeedbackSourceParamSchema = z.object({ source: FeedbackSourceSchema });

export const QuotationFeedbackLinkSchema = z
  .object({
    source: FeedbackSourceSchema,
    /** Link riêng của tour (đã thay MATOUR bằng số báo giá); không có link điền sẵn thì là link form chung. */
    url: z.string(),
    prefilled: z.boolean(),
    tourCode: z.string(),
  })
  .openapi('QuotationFeedbackLink');
