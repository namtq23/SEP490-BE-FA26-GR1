import { z } from '../../docs/zod.js';
import { PaginationQuerySchema, paginatedSchema } from '../../shared/http/pagination.js';

const StatusSchema = z.enum(['ACTIVE', 'INACTIVE']);

export const AttractionSchema = z
  .object({
    id: z.number().int(),
    supplierId: z.number().int(),
    name: z.string(),
    address: z.string().nullable(),
    status: StatusSchema,
    ticketTypeCount: z.number().int(),
    activePriceCount: z.number().int().openapi({ description: 'Giá is_active còn hiệu lực hôm nay' }),
  })
  .openapi('Attraction');

export const PublishedPriceSchema = z
  .object({
    servicePriceId: z.number().int(),
    netPrice: z.number(),
    currencyCode: z.string(),
    pricingUnit: z.string(),
    validFrom: z.string(),
    validTo: z.string(),
  })
  .openapi('PublishedPrice', {
    description: 'Giá công bố (không HĐ) đang hiệu lực hôm nay; ưu tiên mọi phân khúc, rồi NET thấp nhất',
  });

export const TicketTypeSchema = z
  .object({
    id: z.number().int(),
    attractionId: z.number().int(),
    name: z.string(),
    visitorCategory: z.string().nullable(),
    eligibilityConditions: z.string().nullable(),
    serviceRef: z.string().openapi({ example: 'TICKET:7' }),
    currentPublishedPrice: PublishedPriceSchema.nullable(),
    isActive: z.boolean().optional(),
  })
  .openapi('TicketType');

export const AttractionDetailSchema = AttractionSchema.extend({
  supplier: z.object({ id: z.number().int(), code: z.string(), name: z.string(), status: StatusSchema }),
  ticketTypes: z.array(TicketTypeSchema),
}).openapi('AttractionDetail');

export const TicketTypeDetailSchema = TicketTypeSchema.extend({
  attraction: z.object({ id: z.number().int(), name: z.string(), status: StatusSchema }),
  supplier: z.object({ id: z.number().int(), code: z.string(), name: z.string() }),
}).openapi('TicketTypeDetail');

// ---- BE-ATT-06 ----
export const AttractionListQuerySchema = PaginationQuerySchema.extend({
  supplierId: z.coerce.number().int().positive().optional(),
  status: z.enum(['ACTIVE', 'INACTIVE', 'ALL']).default('ACTIVE'),
  search: z.string().trim().min(1).optional().openapi({ description: 'Tên điểm tham quan hoặc tên NCC' }),
});
export type AttractionListQuery = z.output<typeof AttractionListQuerySchema>;
export const AttractionPageSchema = paginatedSchema(
  AttractionSchema.extend({ supplierCode: z.string(), supplierName: z.string() }).openapi(
    'AttractionListItem',
  ),
  'AttractionPage',
);

// ---- Ghi ----
const attractionFields = {
  name: z.string().trim().min(1).max(255).openapi({ example: 'Bà Nà Hills' }),
  address: z.string().trim().max(2000).nullish(),
  status: StatusSchema.optional(),
};
export const CreateAttractionBodySchema = z.object(attractionFields).openapi('CreateAttractionBody');
export type CreateAttractionBody = z.output<typeof CreateAttractionBodySchema>;
export const UpdateAttractionBodySchema = z
  .object(attractionFields)
  .partial()
  .strict()
  .openapi('UpdateAttractionBody');
export type UpdateAttractionBody = z.output<typeof UpdateAttractionBodySchema>;

const ticketFields = {
  name: z.string().trim().min(1).max(100).openapi({ example: 'Vé người lớn' }),
  // Chuẩn hoá chữ hoa; gợi ý ADULT | CHILD | SENIOR | INFANT.
  visitorCategory: z
    .string()
    .trim()
    .max(50)
    .transform((v) => v.toUpperCase())
    .nullish()
    .openapi({ example: 'ADULT' }),
  eligibilityConditions: z.string().trim().max(2000).nullish(),
};
export const CreateTicketTypeBodySchema = z.object(ticketFields).openapi('CreateTicketTypeBody');
export type CreateTicketTypeBody = z.output<typeof CreateTicketTypeBodySchema>;
export const UpdateTicketTypeBodySchema = z
  .object(ticketFields)
  .partial()
  .strict()
  .openapi('UpdateTicketTypeBody');
export type UpdateTicketTypeBody = z.output<typeof UpdateTicketTypeBodySchema>;
