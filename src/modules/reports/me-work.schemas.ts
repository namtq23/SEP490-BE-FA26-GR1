import { z } from '../../docs/zod.js';
import { paginatedSchema } from '../../shared/http/pagination.js';
import { WorkOverviewSchemas } from './work-overview.schemas.js';

export const MeWorkQuerySchema = z
  .object({
    draftPage: z.coerce.number().int().min(1).max(100000).default(1),
    waitingPage: z.coerce.number().int().min(1).max(100000).default(1),
    pendingPage: z.coerce.number().int().min(1).max(100000).default(1),
    rulePage: z.coerce.number().int().min(1).max(100000).default(1),
    pageSize: z.coerce.number().int().min(1).max(50).default(10),
  })
  .strict();
export type MeWorkQuery = z.output<typeof MeWorkQuerySchema>;

export const WorkQuotationSchema = z.object({
  id: z.number().int(),
  quotationNumber: z.string(),
  versionNumber: z.number().int(),
  status: z.enum(['DRAFT', 'READY', 'SENT', 'CONFIRMED']),
  partnerName: z.string(),
  tourName: z.string(),
  startDate: z.string(),
  payingGuestCount: z.number().int(),
  focGuestCount: z.number().int(),
  currencyCode: z.string(),
  pricePerPerson: z.number(),
  createdAt: z.string(),
  sentAt: z.string().nullable(),
  validUntil: z.string(),
  appliedVersionId: z.number().int().nullable(),
  appliedVersionNumber: z.number().int().nullable(),
  daysToExpiry: z.number().int(),
  expiry: z.enum(['expired', 'today', 'soon', 'valid']),
  waitingDays: z.number().int().nullable(),
});
export type WorkQuotation = z.output<typeof WorkQuotationSchema>;
export type WorkQuotationRow = Omit<WorkQuotation, 'daysToExpiry' | 'expiry' | 'waitingDays'>;

export const MeWorkSchema = z
  .object({
    asOf: z.string(),
    soonExpiringDays: z.number().int(),
    monthlyQuotationCount: z.number().int(),
    drafts: paginatedSchema(WorkQuotationSchema, 'MyDraftQuotations'),
    waiting: paginatedSchema(WorkQuotationSchema, 'MyWaitingQuotations'),
    departures: z.array(WorkQuotationSchema),
    ...WorkOverviewSchemas,
  })
  .openapi('SellerMyWork');
