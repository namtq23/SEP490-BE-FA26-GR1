import { z } from '../../docs/zod.js';

/** Tên một khu vực: chữ cái (có dấu), số, dấu cách, gạch ngang, dấu nháy, chấm, ngoặc. Không dấu phẩy: mỗi khu vực một lần nhập. */
export const AREA_NAME_PATTERN = /^[\p{L}\p{M}0-9 .'’()-]+$/u;
const areaName = () =>
  z
    .string()
    .transform((v) => v.trim().replace(/\s+/g, ' '))
    .pipe(
      z
        .string()
        .min(2, 'Tên khu vực tối thiểu 2 ký tự')
        .max(150)
        .regex(AREA_NAME_PATTERN, 'Tên khu vực chỉ gồm chữ, số, dấu cách, gạch ngang; mỗi lần nhập một khu vực, không dùng dấu phẩy hay dấu gạch chéo')
        .refine((v) => /\p{L}/u.test(v), 'Tên khu vực phải có chữ cái'),
    );

export const AdministrativeAreaSchema = z
  .object({
    id: z.number().int(),
    countryId: z.number().int(),
    countryName: z.string(),
    code: z.string(),
    name: z.string(),
    areaType: z.string(),
  })
  .openapi('AdministrativeArea');

export const AdministrativeAreaListQuerySchema = z.object({
  countryId: z.coerce.number().int().positive().optional(),
});

export const CreateAdministrativeAreaBodySchema = z
  .object({
    countryId: z.number().int().positive(),
    name: areaName().openapi({ example: 'Quảng Ninh' }),
    /** Bỏ trống = tự sinh từ tên (vd QUANG-NINH). */
    code: z
      .string()
      .trim()
      .regex(/^[A-Z0-9_-]{1,50}$/, 'Mã gồm chữ hoa, số, gạch dưới, gạch ngang')
      .optional(),
    areaType: z.string().trim().min(1).max(50).default('PROVINCE'),
  })
  .strict()
  .openapi('CreateAdministrativeAreaBody');
export const UpdateAdministrativeAreaBodySchema = z
  .object({ name: areaName().openapi({ example: 'Quảng Ninh' }) })
  .strict()
  .openapi('UpdateAdministrativeAreaBody');
export type UpdateAdministrativeAreaBody = z.output<typeof UpdateAdministrativeAreaBodySchema>;
export type CreateAdministrativeAreaBody = z.output<typeof CreateAdministrativeAreaBodySchema>;
