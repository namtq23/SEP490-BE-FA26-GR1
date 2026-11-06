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
    code: z.string(),
    name: z.string(),
    startDate: z.string().openapi({ format: 'date' }),
    endDate: z.string().openapi({ format: 'date' }),
    seasonType: SeasonTypeSchema.nullable(),
    priority: z.number().int(),
    defaultSurchargePct: z.number(),
    disabled: z.boolean(),
  })
  .openapi('Season');
const seasonCode = (example: string) =>
  z
    .string()
    .trim()
    .regex(/^[A-Z0-9_]{2,12}$/, 'Mã gồm 2–12 chữ hoa, số, gạch dưới')
    .openapi({ example });
const seasonFields = z.object({
  code: seasonCode('TET_2027'),
  name: z.string().trim().min(1).max(100).openapi({ example: 'Cao điểm Tết 2027' }),
  startDate: isoDate(),
  endDate: isoDate(),
  seasonType: SeasonTypeSchema.nullish(),
  priority: z.number().int().min(1).max(10).default(5),
  defaultSurchargePct: z.number().min(-50).max(100).default(0),
});
const datesInOrder = (v: { startDate?: string; endDate?: string }) =>
  !v.startDate || !v.endDate || v.startDate <= v.endDate;
const datesMessage = { message: 'startDate phải <= endDate', path: ['endDate'] };
export const CreateSeasonBodySchema = seasonFields
  .refine(datesInOrder, datesMessage)
  .openapi('CreateSeasonBody');
export const UpdateSeasonBodySchema = seasonFields
  .partial()
  .extend({
    priority: z.number().int().min(1).max(10).optional(),
    defaultSurchargePct: z.number().min(-50).max(100).optional(),
  })
  .refine(datesInOrder, datesMessage)
  .openapi('UpdateSeasonBody');
export const SetDisabledBodySchema = z.object({ disabled: z.boolean() }).openapi('SetDisabledBody');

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
    sortOrder: z.number().int(),
    disabled: z.boolean(),
  })
  .openapi('MarketSegment');
const segmentCode = (example: string) =>
  z
    .string()
    .trim()
    .regex(/^[A-Z0-9_]{2,20}$/, 'Mã gồm chữ hoa, số, gạch dưới')
    .openapi({ example });
const segmentFields = z.object({
  code: segmentCode('DONG_A'),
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

// ---- Hạng sao ----
export const EquivalentTierSchema = z
  .enum(['STANDARD', 'INTERNATIONAL', 'LOCAL', 'NEAR_THRESHOLD'])
  .openapi('EquivalentTier');
export const StarTierSchema = z
  .object({
    id: z.number().int(),
    code: z.string(),
    name: z.string(),
    stars: z.union([z.literal(3), z.literal(4), z.literal(5)]),
    equivalentTier: EquivalentTierSchema,
    sortOrder: z.number().int(),
  })
  .openapi('StarTier');
const starTierFields = z.object({
  code: z
    .string()
    .trim()
    .regex(/^[A-Z0-9_]{1,20}$/, 'Mã gồm chữ hoa, số, gạch dưới')
    .openapi({ example: '5_INTL' }),
  name: z.string().trim().min(1).max(100).openapi({ example: '5★ quốc tế' }),
  stars: z.union([z.literal(3), z.literal(4), z.literal(5)]),
  equivalentTier: EquivalentTierSchema,
});
export const CreateStarTierBodySchema = starTierFields.openapi('CreateStarTierBody');
export const UpdateStarTierBodySchema = starTierFields.partial().openapi('UpdateStarTierBody');

// ---- Khu vực (quốc gia) ----
export const RegionSchema = z
  .object({ id: z.number().int(), code: z.string(), name: z.string() })
  .openapi('Region');

// ---- Vùng miền (vận chuyển) ----
export const VehicleRegionSchema = z
  .object({ id: z.number().int(), code: z.string(), name: z.string() })
  .openapi('VehicleRegion');

// ---- Mức dùng (chặn xoá khi đã liên kết) ----
export const CatalogUsageSchema = z
  .object({
    seasons: z.record(z.string(), z.number().int()),
    segments: z.record(z.string(), z.object({ sheets: z.number().int(), quotes: z.number().int() })),
    starTiers: z.record(z.string(), z.number().int()),
  })
  .openapi('CatalogUsage');

export type CreateSeasonBody = z.output<typeof CreateSeasonBodySchema>;
export type UpdateSeasonBody = z.output<typeof UpdateSeasonBodySchema>;
export type CreateMarketSegmentBody = z.output<typeof CreateMarketSegmentBodySchema>;
export type UpdateMarketSegmentBody = z.output<typeof UpdateMarketSegmentBodySchema>;
export type CreateStarTierBody = z.output<typeof CreateStarTierBodySchema>;
export type UpdateStarTierBody = z.output<typeof UpdateStarTierBodySchema>;
