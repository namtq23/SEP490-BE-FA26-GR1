import { isoDate } from '../../docs/common.schemas.js';
import { z } from '../../docs/zod.js';
import { ServicePriceSchema } from './prices.schemas.js';

export const AttractionPriceQuery = z.object({ supplierId: z.coerce.number().int().positive() });
export const AttractionPrices = z.array(ServicePriceSchema).openapi('AttractionDirectPrices');
export const SaveAttractionPrice = z
  .object({
    supplierId: z.number().int().positive(),
    ticketTypeId: z.number().int().positive(),
    /** Để trống = thêm khoảng giá; có ID = thay giá đó bằng bản mới, giữ lịch sử. */
    previousPriceId: z.number().int().positive().optional(),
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
