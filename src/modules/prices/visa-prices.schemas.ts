import { isoDate } from '../../docs/common.schemas.js';
import { z } from '../../docs/zod.js';
import { ServicePriceSchema } from './prices.schemas.js';
import { AttractionPriceContextQuery, AttractionPriceRulesSchema } from './attraction-prices.schemas.js';

export const VISA_PRICING_UNITS = ['PERSON', 'GROUP'] as const;
export const MAX_BULK_VISA_PRICES = 100;

export const VisaPriceQuery = z.object({ supplierId: z.coerce.number().int().positive() });
export const VisaPrices = z.array(ServicePriceSchema).openapi('VisaDirectPrices');
export const VisaPriceContextQuery = AttractionPriceContextQuery;
export const VisaPriceRulesSchema = AttractionPriceRulesSchema.openapi('VisaPriceRules');

const usd = () =>
  z
    .number()
    .min(0)
    .max(999999999999)
    .refine((v) => Math.abs(v * 100 - Math.round(v * 100)) < 1e-6, { message: 'Tối đa 2 chữ số thập phân' })
    .openapi({ example: 45 });

const saveVisaPriceFields = z
  .object({
    supplierId: z.number().int().positive(),
    visaServiceId: z.number().int().positive(),
    /** Để trống = thêm khoảng giá; có ID = thay giá đó bằng bản mới, giữ lịch sử. */
    previousPriceId: z.number().int().positive().optional(),
    priceContractId: z.number().int().positive().nullish(),
    seasonId: z.number().int().positive().nullish(),
    unitPrice: usd().openapi({ description: 'Đơn giá USD (theo người hoặc theo đoàn)' }),
    pricingUnit: z.enum(VISA_PRICING_UNITS).default('PERSON'),
    validFrom: isoDate(),
    validTo: isoDate(),
    conditions: z.string().trim().max(5000).nullish(),
  })
  .strict();

const validRange = (v: { validFrom: string; validTo: string }) => v.validFrom <= v.validTo;
const rangeError = { message: 'Ngày hết hiệu lực phải từ ngày bắt đầu trở đi', path: ['validTo'] };

export const SaveVisaPrice = saveVisaPriceFields.refine(validRange, rangeError).openapi('SaveVisaDirectPrice');
export type SaveVisaPriceInput = z.output<typeof SaveVisaPrice>;

export const BulkSaveVisaPrices = z
  .object({
    supplierId: z.number().int().positive(),
    items: z
      .array(saveVisaPriceFields.omit({ supplierId: true }).refine(validRange, rangeError))
      .min(1)
      .max(MAX_BULK_VISA_PRICES),
  })
  .strict()
  .openapi('BulkSaveVisaDirectPrices');
export type BulkSaveVisaPricesInput = z.output<typeof BulkSaveVisaPrices>;
export const BulkVisaPricesResult = z.array(ServicePriceSchema).openapi('BulkVisaDirectPricesResult');
