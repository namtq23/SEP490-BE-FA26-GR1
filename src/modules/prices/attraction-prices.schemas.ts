import { isoDate } from '../../docs/common.schemas.js';
import { z } from '../../docs/zod.js';
import { ServicePriceSchema } from './prices.schemas.js';
import { SheetRulesSchema } from '../pricing-rules/pricing-rules.schemas.js';

export const AttractionPriceQuery = z.object({ supplierId: z.coerce.number().int().positive() });
export const AttractionPrices = z.array(ServicePriceSchema).openapi('AttractionDirectPrices');
export const AttractionPriceRulesSchema = SheetRulesSchema.extend({
  context: SheetRulesSchema.shape.context.extend({ seasonId: z.number().int().nullable() }),
}).openapi('AttractionPriceRules');
export const AttractionPriceContextQuery = z
  .object({
    supplierId: z.coerce.number().int().positive(),
    priceContractId: z.coerce.number().int().positive().optional(),
    seasonId: z.coerce.number().int().positive().optional(),
    validFrom: isoDate(),
    validTo: isoDate(),
  })
  .refine((v) => v.validFrom <= v.validTo, { message: 'Khoảng hiệu lực không hợp lệ', path: ['validTo'] });
export const SaveAttractionPrice = z
  .object({
    supplierId: z.number().int().positive(),
    ticketTypeId: z.number().int().positive(),
    /** Để trống = thêm khoảng giá; có ID = thay giá đó bằng bản mới, giữ lịch sử. */
    previousPriceId: z.number().int().positive().optional(),
    priceContractId: z.number().int().positive().nullish(),
    seasonId: z.number().int().positive().nullish(),
    unitPrice: z.number().int().min(0).max(999999999999),
    validFrom: isoDate(),
    validTo: isoDate(),
    conditions: z.string().trim().max(5000).nullish(),
    focPaidQuantity: z.number().int().min(1).max(32767).nullish(),
    focFreeQuantity: z.number().int().min(1).max(32767).nullish(),
  })
  .strict()
  .refine((v) => v.validFrom <= v.validTo, {
    message: 'Ngày hết hiệu lực phải từ ngày bắt đầu trở đi',
    path: ['validTo'],
  })
  .refine((v) => (v.focPaidQuantity == null) === (v.focFreeQuantity == null), {
    message: 'FOC phải có đủ hai số',
    path: ['focPaidQuantity'],
  })
  .openapi('SaveAttractionDirectPrice');
export type SaveAttractionPriceInput = z.output<typeof SaveAttractionPrice>;
