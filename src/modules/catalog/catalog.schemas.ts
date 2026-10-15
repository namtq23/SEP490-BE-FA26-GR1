import { z } from '../../docs/zod.js';
import { isoDate } from '../../docs/common.schemas.js';

const code = (example: string) => z.string().trim().min(1).max(50).openapi({ example });

// ---- Bộ phận ----
export const DepartmentSchema = z
  .object({ id: z.number().int(), code: z.string(), name: z.string() })
  .openapi('Department');
export const CreateDepartmentBodySchema = z
  .object({ code: code('LUU_TRU'), name: z.string().trim().min(1).max(100).openapi({ example: 'Lưu trú' }) })
  .openapi('CreateDepartmentBody');
export const UpdateDepartmentBodySchema =
  CreateDepartmentBodySchema.partial().openapi('UpdateDepartmentBody');

// ---- Quyền & vai trò ----
export const PermissionSchema = z
  .object({ id: z.number().int(), code: z.string(), name: z.string(), module: z.string() })
  .openapi('Permission');
export const RoleSchema = z
  .object({
    id: z.number().int(),
    code: z.string(),
    name: z.string(),
    permissions: z.array(z.string()).openapi({ example: ['quotation.manage', 'quotation.view'] }),
  })
  .openapi('Role');
const permissionCodes = z.array(z.string().min(1)).openapi({ example: ['price.view'] });
export const CreateRoleBodySchema = z
  .object({
    code: code('KE_TOAN'),
    name: z.string().trim().min(1).max(100).openapi({ example: 'Kế toán' }),
    permissionCodes: permissionCodes.default([]),
  })
  .openapi('CreateRoleBody');
export type CreateRoleBody = z.output<typeof CreateRoleBodySchema>;
export const UpdateRoleBodySchema = CreateRoleBodySchema.omit({ permissionCodes: true })
  .partial()
  .openapi('UpdateRoleBody');
export const SetRolePermissionsBodySchema = z.object({ permissionCodes }).openapi('SetRolePermissionsBody');

// ---- Mùa ----
export const SeasonTypeSchema = z.enum(['PEAK', 'OFF_PEAK', 'SHOULDER', 'HOLIDAY']).openapi('SeasonType');
export const SeasonSchema = z
  .object({
    id: z.number().int(),
    name: z.string(),
    startDate: z.string().openapi({ format: 'date' }),
    endDate: z.string().openapi({ format: 'date' }),
    seasonType: SeasonTypeSchema.nullable(),
    priority: z.number().int(),
  })
  .openapi('Season');
const seasonFields = z.object({
  name: z.string().trim().min(1).max(100).openapi({ example: 'Cao điểm Tết 2027' }),
  startDate: isoDate(),
  endDate: isoDate(),
  seasonType: SeasonTypeSchema.nullish(),
  priority: z.number().int().min(1).max(10).default(5),
});
const datesInOrder = (v: { startDate?: string; endDate?: string }) =>
  !v.startDate || !v.endDate || v.startDate <= v.endDate;
const datesMessage = { message: 'startDate phải <= endDate', path: ['endDate'] };
export const CreateSeasonBodySchema = seasonFields
  .refine(datesInOrder, datesMessage)
  .openapi('CreateSeasonBody');
export const UpdateSeasonBodySchema = seasonFields
  .partial()
  .extend({ priority: z.number().int().min(1).max(10).optional() })
  .refine(datesInOrder, datesMessage)
  .openapi('UpdateSeasonBody');

// ---- Phân khúc thị trường ----
export const MarketSegmentSchema = z
  .object({
    id: z.number().int(),
    code: z.string(),
    name: z.string(),
    description: z.string().nullable(),
    markupMin: z.number().nullable(),
    markupMax: z.number().nullable(),
    countries: z.array(z.string()).openapi({ example: ['TW', 'CN'] }),
  })
  .openapi('MarketSegment');
const segmentFields = z.object({
  code: code('DONG_A'),
  name: z.string().trim().min(1).max(100).openapi({ example: 'Đông Á' }),
  description: z.string().nullish(),
  markupMin: z.number().min(0).max(999).nullish(),
  markupMax: z.number().min(0).max(999).nullish(),
  countries: z.array(z.string().regex(/^[A-Z]{2,3}$/)).default([]),
});
export const CreateMarketSegmentBodySchema = segmentFields.openapi('CreateMarketSegmentBody');
export const UpdateMarketSegmentBodySchema = segmentFields
  .partial()
  .extend({ countries: z.array(z.string().regex(/^[A-Z]{2,3}$/)).optional() })
  .openapi('UpdateMarketSegmentBody');

export type CreateSeasonBody = z.output<typeof CreateSeasonBodySchema>;
export type UpdateSeasonBody = z.output<typeof UpdateSeasonBodySchema>;
export type CreateMarketSegmentBody = z.output<typeof CreateMarketSegmentBodySchema>;
export type UpdateMarketSegmentBody = z.output<typeof UpdateMarketSegmentBodySchema>;
