import { isoDate } from '../../docs/common.schemas.js';
import { z } from '../../docs/zod.js';
import { PaginationQuerySchema, paginatedSchema } from '../../shared/http/pagination.js';

const date = () => z.string().openapi({ format: 'date', example: '2026-12-01' });
const datesInOrder = (v: { validFrom?: string; validTo?: string }) =>
  !v.validFrom || !v.validTo || v.validFrom <= v.validTo;
const datesMessage = { message: 'validFrom phải <= validTo', path: ['validTo'] };

/** Trạng thái hiệu lực tính theo ngày `asOf` (mặc định hôm nay). */
export const ContractStatusSchema = z
  .enum(['UPCOMING', 'ACTIVE', 'EXPIRING', 'EXPIRED'])
  .openapi('PriceContractStatus');

/**
 * Mã loại hợp đồng — tham chiếu danh mục `contract_kind` (Cấu hình › Loại hợp đồng), không phải enum
 * cứng: bộ phận Lưu trú tự thêm loại mới. Service kiểm mã có trong danh mục và chưa bị khoá.
 */
export const ContractKindSchema = z
  .string()
  .trim()
  .regex(/^[A-Z0-9_]{1,20}$/, 'Mã loại gồm chữ hoa, số, gạch dưới')
  .openapi('PriceContractKind', { example: 'PRINCIPLE' });

// ---------------- Hợp đồng giá ----------------
export const ContractSchema = z
  .object({
    id: z.number().int(),
    supplierId: z.number().int(),
    // DB 57 bảng: HĐ cũ có thể chưa ghi người nhập.
    recordedBy: z.number().int().nullable(),
    contractNumber: z.string(),
    validFrom: date(),
    validTo: date(),
    documentUrl: z.string().nullable(),
    kind: ContractKindSchema,
    /** Đang đàm phán: bảng giá theo HĐ này chỉ lưu nháp, chưa gửi duyệt được. */
    negotiating: z.boolean(),
    note: z.string().nullable(),
  })
  .openapi('PriceContract');

/** Dòng danh sách HĐ (BE-PRC-01): chỉ thêm các cột màn danh sách cần. */
export const ContractListItemSchema = ContractSchema.extend({
  supplierCode: z.string(),
  supplierName: z.string(),
  status: ContractStatusSchema,
  daysToExpiry: z.number().int().openapi({ description: 'validTo − asOf (âm khi đã hết hạn)' }),
  addendumCount: z.number().int(),
  priceCount: z.number().int().openapi({ description: 'Số giá đang dùng (is_active)' }),
}).openapi('PriceContractListItem');
export const ContractPageSchema = paginatedSchema(ContractListItemSchema, 'PriceContractPage');

export const ContractListQuerySchema = PaginationQuerySchema.extend({
  supplierId: z.coerce.number().int().positive().optional(),
  activeOn: isoDate().optional().openapi({ description: 'Chỉ HĐ còn hiệu lực vào ngày này' }),
  search: z.string().trim().min(1).optional().openapi({ description: 'Tìm theo số HĐ' }),
  status: ContractStatusSchema.optional(),
  expiringWithinDays: z.coerce.number().int().min(1).max(365).default(30),
  asOf: isoDate().optional().openapi({ description: 'Ngày tính trạng thái; mặc định hôm nay' }),
});
export type ContractListQuery = z.output<typeof ContractListQuerySchema>;

/**
 * Quy ước số HĐ: `<mã NCC>-<năm>-<số thứ tự 2 chữ số>` (vd `HGD-2026-01`), chữ in hoa/số/gạch ngang.
 * Giữ `max(100)` theo cột DB; phần đuôi cho phép dài hơn 2 số để không chặn HĐ thứ 100+ của một NCC.
 */
export const CONTRACT_NUMBER_PATTERN = /^[A-Z0-9]+(?:-[A-Z0-9]+)*$/;
const contractNumberField = () =>
  z
    .string()
    .trim()
    .min(4)
    .max(100)
    .regex(CONTRACT_NUMBER_PATTERN, 'Số HĐ chỉ gồm chữ in hoa, số và gạch ngang (vd HGD-2026-01)')
    .openapi({ example: 'HGD-2026-01' });

/** Gợi ý số HĐ kế tiếp cho một NCC trong năm (BE sinh, FE điền sẵn vào form). */
export const NextContractNumberQuerySchema = z.object({
  supplierId: z.coerce.number().int().positive(),
  year: z.coerce.number().int().min(2000).max(2100).optional().openapi({
    description: 'Năm trong mã; mặc định năm hiện tại',
  }),
});
export type NextContractNumberQuery = z.output<typeof NextContractNumberQuerySchema>;
export const NextContractNumberSchema = z
  .object({ contractNumber: z.string() })
  .openapi('NextContractNumber');

/** Kiểm tra số HĐ còn trống trong phạm vi 1 NCC (DB unique theo (supplier_id, contract_number)). */
export const ContractNumberAvailabilityQuerySchema = z.object({
  supplierId: z.coerce.number().int().positive(),
  contractNumber: z.string().trim().min(1).max(100),
  excludeId: z.coerce.number().int().positive().optional().openapi({ description: 'Bỏ qua HĐ đang sửa' }),
});
export type ContractNumberAvailabilityQuery = z.output<typeof ContractNumberAvailabilityQuerySchema>;
export const ContractNumberAvailabilitySchema = z
  .object({ available: z.boolean() })
  .openapi('ContractNumberAvailability');

const contractFields = z.object({
  supplierId: z.number().int().positive(),
  contractNumber: contractNumberField(),
  kind: ContractKindSchema.default('ANNUAL'),
  validFrom: isoDate(),
  validTo: isoDate(),
  negotiating: z.boolean().default(false),
  note: z
    .string()
    .trim()
    .max(300)
    .nullish()
    .transform((v) => (v ? v : null)),
  documentUrl: z
    .string()
    .trim()
    .url()
    .or(z.literal(''))
    .nullish()
    .transform((v) => (v ? v : null)),
});
export const CreateContractBodySchema = contractFields
  .refine(datesInOrder, datesMessage)
  .openapi('CreateContractBody');
export type CreateContractBody = z.output<typeof CreateContractBodySchema>;
export const UpdateContractBodySchema = contractFields
  .omit({ supplierId: true })
  .partial()
  .refine(datesInOrder, datesMessage)
  .openapi('UpdateContractBody');
export type UpdateContractBody = z.output<typeof UpdateContractBodySchema>;

// ---------------- Phụ lục ----------------
export const AddendumSchema = z
  .object({
    id: z.number().int(),
    priceContractId: z.number().int(),
    addendumNumber: z.string(),
    /** Mã loại phụ lục trong danh mục (`OFFER` = NCC chào giá ưu đãi cho một khoảng thời gian). */
    kind: ContractKindSchema,
    /** Số phiên bản trong cùng (HĐ, loại) — mỗi lần NCC gửi bảng mới là một version để so sánh. */
    version: z.number().int(),
    /** Phụ lục đã bị version mới thay thế thì trỏ sang id của bản mới. */
    supersededBy: z.number().int().nullable(),
    note: z.string().nullable(),
    validFrom: date(),
    validTo: date(),
    documentUrl: z.string().nullable(),
  })
  .openapi('ContractAddendum');

export const AddendumListItemSchema = AddendumSchema.extend({
  status: ContractStatusSchema,
  priceCount: z.number().int().openapi({ description: 'Số giá gắn phụ lục (kể cả đã ẩn)' }),
}).openapi('ContractAddendumListItem');

/** Chi tiết HĐ (BE-PRC-02) cho hồ sơ NCC. */
export const ContractDetailSchema = ContractSchema.extend({
  status: ContractStatusSchema,
  daysToExpiry: z.number().int(),
  supplier: z.object({ id: z.number().int(), code: z.string(), name: z.string() }),
  addenda: z.array(AddendumListItemSchema),
  priceCounts: z.object({ active: z.number().int(), inactive: z.number().int() }),
}).openapi('PriceContractDetail');

const addendumFields = z.object({
  addendumNumber: z.string().trim().min(1).max(100).openapi({ example: 'PL-01' }),
  /** Loại phụ lục; phải là loại có `isAddendum` trong danh mục. */
  kind: ContractKindSchema.default('PROMOTION'),
  note: z
    .string()
    .trim()
    .max(300)
    .nullish()
    .transform((v) => (v ? v : null)),
  validFrom: isoDate(),
  validTo: isoDate(),
  documentUrl: z
    .string()
    .trim()
    .url()
    .or(z.literal(''))
    .nullish()
    .transform((v) => (v ? v : null)),
});
export const CreateAddendumBodySchema = addendumFields
  .refine(datesInOrder, datesMessage)
  .openapi('CreateAddendumBody');
export type CreateAddendumBody = z.output<typeof CreateAddendumBodySchema>;
export const UpdateAddendumBodySchema = addendumFields
  .partial()
  .refine(datesInOrder, datesMessage)
  .openapi('UpdateAddendumBody');
export type UpdateAddendumBody = z.output<typeof UpdateAddendumBodySchema>;
