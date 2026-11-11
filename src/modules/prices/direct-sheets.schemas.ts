import { z } from '../../docs/zod.js';

/**
 * "Bảng giá trực tiếp": giá visa và vé cảnh điểm nhập thẳng vào Kho giá (không qua bảng giá theo HĐ/mùa).
 * Hiện trong danh sách Bảng giá như một dòng đã duyệt, gom theo NCC + hợp đồng + mùa + khoảng hiệu lực.
 */
export const DirectSheetSchema = z
  .object({
    id: z.string().openapi({ example: 'direct:visa:41:0:0:2026-01-01:2026-12-31' }),
    origin: z.literal('direct'),
    serviceType: z.enum(['visa', 'attraction']),
    supplierId: z.number().int(),
    supplierName: z.string(),
    supplierCode: z.string(),
    supplierCountryId: z.number().int().nullable(),
    contractId: z.number().int().nullable().openapi({ description: 'null = không có hợp đồng' }),
    contractCode: z.string().nullable(),
    seasonId: z.number().int().nullable().openapi({ description: 'null = quanh năm' }),
    seasonName: z.string().nullable(),
    validFrom: z.string().openapi({ format: 'date' }),
    validTo: z.string().openapi({ format: 'date' }),
    priceCount: z.number().int(),
    status: z.enum(['APPROVED', 'EXPIRED']),
    updatedAt: z.string().openapi({ format: 'date-time' }),
  })
  .openapi('DirectPriceSheet');
export const DirectSheetsSchema = z.array(DirectSheetSchema).openapi('DirectPriceSheets');
export type DirectSheet = z.output<typeof DirectSheetSchema>;
