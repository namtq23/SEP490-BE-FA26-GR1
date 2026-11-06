import { z } from '../../docs/zod.js';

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
    name: z.string().trim().min(1).max(150).openapi({ example: 'Quảng Ninh' }),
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
export type CreateAdministrativeAreaBody = z.output<typeof CreateAdministrativeAreaBodySchema>;
