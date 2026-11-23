import { isoDate } from '../../docs/common.schemas.js';
import { z } from '../../docs/zod.js';
import { PriceSheetStatusSchema } from './price-sheets.schemas.js';

/** UC-K03 — một phiên bản bảng giá trong lịch sử theo NCC (Kho giá → "vN"). */
export const PriceSheetVersionSchema = z
  .object({
    sheetId: z.number().int().positive(),
    seasonId: z.number().int().positive(),
    seasonName: z.string(),
    version: z.number().int(),
    status: PriceSheetStatusSchema,
    effectiveFrom: isoDate().nullable(),
    effectiveTo: isoDate().nullable(),
    contractCode: z.string(),
    /** Đợt offer của HĐ nguyên tắc (`PL-02 · v3`); null = bảng giá của chính HĐ. */
    addendumLabel: z.string().nullable(),
    approvedBy: z.number().int().nullable(),
    approvedByName: z.string().nullable(),
    approvedAt: z.string().nullable().openapi({ format: 'date-time' }),
    /** Đã có bản mới hơn được duyệt cùng HĐ × phụ lục × mùa (không còn nằm trong Kho giá). */
    superseded: z.boolean(),
  })
  .openapi('PriceSheetVersion');
export type PriceSheetVersion = z.output<typeof PriceSheetVersionSchema>;

export const PriceSheetVersionsSchema = z.array(PriceSheetVersionSchema).openapi('PriceSheetVersions');
