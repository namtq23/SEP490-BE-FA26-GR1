import { isoDate } from '../../docs/common.schemas.js';
import { z } from '../../docs/zod.js';

/** Giới hạn hợp lý của tỷ giá VND/USD (khớp CHECK trong DB): chặn gõ nhầm 25.4 hay 254000000. */
export const MIN_RATE = 1000;
export const MAX_RATE = 1_000_000;

export const ExchangeRatePeriodSchema = z
  .object({
    id: z.number().int(),
    /** Số VND cho 1 USD. */
    rate: z.number(),
    validFrom: z.string(),
    validTo: z.string(),
    note: z.string().nullable(),
    updatedByName: z.string().nullable(),
    updatedAt: z.string(),
  })
  .openapi('ExchangeRatePeriod');
export type ExchangeRatePeriodDto = z.output<typeof ExchangeRatePeriodSchema>;

const fields = z.object({
  rate: z
    .number()
    .min(MIN_RATE, `Tỷ giá tối thiểu ${MIN_RATE.toLocaleString('vi-VN')} VND/USD`)
    .max(MAX_RATE, `Tỷ giá tối đa ${MAX_RATE.toLocaleString('vi-VN')} VND/USD`)
    .openapi({ example: 25400 }),
  validFrom: isoDate().openapi({ example: '2026-12-01' }),
  validTo: isoDate().openapi({ example: '2026-12-31' }),
  note: z
    .string()
    .trim()
    .max(500)
    .nullish()
    .transform((v) => v || null),
});
const datesInOrder = (v: { validFrom?: string; validTo?: string }) =>
  !v.validFrom || !v.validTo || v.validTo >= v.validFrom;
const DATES = { message: 'Ngày kết thúc phải bằng hoặc sau ngày bắt đầu', path: ['validTo'] };

export const CreateExchangeRateBodySchema = fields
  .strict()
  .refine(datesInOrder, DATES)
  .openapi('CreateExchangeRateBody');
export const UpdateExchangeRateBodySchema = fields
  .partial()
  .strict()
  .refine(datesInOrder, DATES)
  .openapi('UpdateExchangeRateBody');
export type CreateExchangeRateBody = z.output<typeof CreateExchangeRateBodySchema>;
export type UpdateExchangeRateBody = z.output<typeof UpdateExchangeRateBodySchema>;

export const CurrentRateQuerySchema = z.object({
  date: isoDate().optional().openapi({ description: 'Mặc định hôm nay (giờ Việt Nam)' }),
});

/** Tỷ giá áp cho một ngày; `period` null = chưa cấu hình kỳ chứa ngày đó. */
export const CurrentExchangeRateSchema = z
  .object({ date: z.string(), period: ExchangeRatePeriodSchema.nullable() })
  .openapi('CurrentExchangeRate');
