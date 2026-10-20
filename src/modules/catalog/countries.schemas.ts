import { z } from '../../docs/zod.js';
import { PaginationQuerySchema, paginatedSchema } from '../../shared/http/pagination.js';

/** Mã ISO 3166-1 alpha-2 (vd VN) — chỉ nhận mã có trong danh sách quốc gia chuẩn (countries.json). */
const CountryCodeSchema = z
  .string()
  .trim()
  .toUpperCase()
  .regex(/^[A-Z]{2}$/, 'Mã quốc gia gồm 2 chữ cái (ISO 3166-1), vd VN')
  .openapi({ example: 'VN' });

export const CountrySchema = z
  .object({
    id: z.number().int(),
    code: z.string(),
    name: z.string(),
    nameEn: z.string().nullable(),
    supplierCount: z.number().int(),
  })
  .openapi('Country');

export const CountryListQuerySchema = PaginationQuerySchema.extend({
  search: z
    .string()
    .trim()
    .min(1)
    .optional()
    .openapi({ description: 'Tìm theo mã, tên tiếng Việt / tiếng Anh' }),
});
export const CountryPageSchema = paginatedSchema(CountrySchema, 'CountryPage');

export const CountryReferenceQuerySchema = z.object({
  search: z.string().trim().optional().openapi({ description: 'Gõ để tìm: mã, tên tiếng Việt / tiếng Anh' }),
  limit: z.coerce.number().int().min(1).max(50).default(20),
});
export const CountryReferenceSchema = z
  .object({ code: z.string(), name: z.string(), nameEn: z.string(), added: z.boolean() })
  .openapi('CountryReference');

export const CreateCountryBodySchema = z
  .object({
    code: CountryCodeSchema,
    name: z
      .string()
      .trim()
      .min(1)
      .max(100)
      .optional()
      .openapi({ description: 'Bỏ trống → lấy tên tiếng Việt chuẩn' }),
  })
  .openapi('CreateCountryBody');
export const UpdateCountryBodySchema = z
  .object({ name: z.string().trim().min(1).max(100) })
  .openapi('UpdateCountryBody');

export const AddressSuggestionQuerySchema = z.object({
  q: z.string().trim().min(2).max(200).openapi({ description: 'Địa chỉ đang gõ', example: 'Hạ Long' }),
  countryId: z.coerce
    .number()
    .int()
    .positive()
    .optional()
    .openapi({ description: 'Khu vực đã chọn; bỏ trống → gợi ý trong mọi khu vực của danh mục' }),
});
export const AddressSuggestionSchema = z
  .object({
    label: z.string(),
    description: z.string().nullable(),
    countryCode: z.string(),
    countryId: z.number().int(),
    placeId: z.string(),
    source: z.enum(['goong', 'osm']),
  })
  .openapi('AddressSuggestion');

export type AddressSuggestionQuery = z.output<typeof AddressSuggestionQuerySchema>;
export type CountryListQuery = z.output<typeof CountryListQuerySchema>;
export type CountryReferenceQuery = z.output<typeof CountryReferenceQuerySchema>;
export type CreateCountryBody = z.output<typeof CreateCountryBodySchema>;
export type UpdateCountryBody = z.output<typeof UpdateCountryBodySchema>;
