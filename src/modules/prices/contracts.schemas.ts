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

const contractFields = z.object({
  supplierId: z.number().int().positive(),
  contractNumber: z.string().trim().min(1).max(100).openapi({ example: 'HĐ-2026/KS-001' }),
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
