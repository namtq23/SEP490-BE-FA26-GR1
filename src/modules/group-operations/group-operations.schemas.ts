import { z } from '../../docs/zod.js';
import { EvisaProfile, emptyEvisaProfile } from './evisa-profile.schemas.js';
const text = z.string().trim().min(1).max(2000);
const id = z.number().int().positive();
export const GroupFromQuoteInput = z.object({
  name: text,
  quotationId: id,
  isDemo: z.boolean().default(false),
});
export const LinkQuoteInput = z.object({ quotationId: id });
export const GroupInput = z
  .object({
    name: text,
    tourId: id,
    quotationId: id.nullable().default(null),
    partnerAgentId: id,
    startDate: z.iso.date(),
    endDate: z.iso.date(),
    isDemo: z.boolean().default(false),
  })
  .refine((v) => v.endDate >= v.startDate, 'Ngày kết thúc phải sau ngày bắt đầu');
export const GuestProfile = EvisaProfile;
export const GuestInput = z.object({
  fullName: text,
  nationality: z.string().trim().max(200),
  profile: GuestProfile.default(emptyEvisaProfile),
  needsVisa: z.boolean().default(true),
  documentNote: z.string().max(2000).default(''),
});
export const GuestEditInput = GuestInput.extend({ previous: GuestInput });
export const GuestParams = z.object({
  id: z.coerce.number().int().positive(),
  guestId: z.coerce.number().int().positive(),
});
export const RateInput = z
  .object({
    name: text,
    region: text,
    unitPrice: z.number().nonnegative(),
    currencyCode: z.enum(['USD', 'VND']),
    validFrom: z.iso.date(),
    validUntil: z.iso.date().nullable().default(null),
  })
  .refine((v) => !v.validUntil || v.validUntil >= v.validFrom, 'Ngày hiệu lực không hợp lệ');
export const TransportAssignment = z.object({
  quotationItemId: id,
  pickupTime: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Nhập giờ đón HH:mm'),
  pickupPoint: z.string().trim().min(1).max(500),
  dropoffPoint: z.string().trim().min(1).max(500),
  note: z.string().max(1000).default(''),
});
export const RequestDetails = z.object({
  transportAssignments: z.array(TransportAssignment).max(100).default([]),
  title: text,
  deadline: z.iso.date(),
  requirements: z.string().max(4000).default(''),
  rateId: id.nullable().default(null),
  guestIds: z.array(id).max(500).default([]),
  route: z.string().max(2000).default(''),
  vehicle: z.string().max(200).default(''),
  passengerCount: z.number().int().positive().default(1),
});
export const RequestInput = z.object({
  kind: z.enum(['VISA', 'TRANSPORT']),
  /** null = phiếu mở cho cả bộ phận Xe–Visa, ai nhận việc trước thì phụ trách. */
  assignedTo: id.nullable().default(null),
  details: RequestDetails,
});
export const ActionInput = z.discriminatedUnion('action', [
  z.object({
    action: z.literal('PREPARE'),
    rateId: id.nullable(),
    guestIds: z.array(id).max(500),
    body: text,
    revision: id,
  }),
  z.object({ action: z.literal('AMEND'), details: RequestDetails, body: text, revision: id }),
  z.object({ action: z.literal('DOCUMENT'), guestId: id, body: text, revision: id }),
  z.object({ action: z.literal('COMMENT'), body: text }),
  z.object({ action: z.literal('CONFIRM'), body: text, revision: id }),
  z.object({
    action: z.literal('STATUS'),
    status: z.enum(['SUBMITTED', 'ACCEPTED', 'NEEDS_INFO', 'PROCESSING', 'COMPLETED', 'CANCELLED']),
    body: text,
    revision: id,
  }),
  z.object({
    action: z.literal('GUEST'),
    guestId: id,
    status: z.enum(['MISSING', 'READY', 'PROCESSING', 'RESULT_READY', 'DELIVERED']),
    body: text,
    revision: id,
  }),
]);
export type RequestData = z.infer<typeof RequestDetails> & {
  unitPrice?: number;
  currencyCode?: string;
  rateName?: string;
  totalAmount?: number;
};
