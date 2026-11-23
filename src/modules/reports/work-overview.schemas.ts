import { z } from '../../docs/zod.js';
import { paginatedSchema } from '../../shared/http/pagination.js';

export const WorkIssueSchema = z.object({
  code: z.string(),
  message: z.string(),
  itemId: z.number().int().nullable(),
  itemName: z.string().nullable(),
  dayNumber: z.number().int().nullable(),
});
export const AlertQuoteSchema = z.object({
  id: z.number().int(),
  quotationNumber: z.string(),
  versionNumber: z.number().int(),
  partnerName: z.string(),
  tourName: z.string(),
  startDate: z.string(),
});
export const PendingLineSchema = z.object({
  quotation: AlertQuoteSchema,
  itemId: z.number().int(),
  itemName: z.string(),
  dayNumber: z.number().int().nullable(),
  supplierName: z.string().nullable(),
  reason: z.string(),
});
export const RuleAlertSchema = z.object({ quotation: AlertQuoteSchema, issues: z.array(WorkIssueSchema) });
export const WorkOverviewSchemas = {
  pendingPrices: paginatedSchema(PendingLineSchema, 'MyPendingPriceLines'),
  ruleAlerts: paginatedSchema(RuleAlertSchema, 'MyRuleAlertQuotations'),
  reminders: z.object({
    expiredOffers: z.number().int(),
    expiringOffers: z.number().int(),
    overdueDrafts: z.number().int(),
    departingSoon: z.number().int(),
  }),
  monthlyFinance: z.object({
    from: z.string(),
    to: z.string(),
    confirmedCount: z.number().int(),
    currencies: z.array(
      z.object({
        currencyCode: z.string(),
        revenue: z.number(),
        cost: z.number(),
        grossProfit: z.number(),
        marginPct: z.number().nullable(),
        quotationCount: z.number().int(),
      }),
    ),
  }),
};
export type WorkIssue = z.infer<typeof WorkIssueSchema>;
export type PendingLine = z.infer<typeof PendingLineSchema>;
export type RuleAlert = z.infer<typeof RuleAlertSchema>;
