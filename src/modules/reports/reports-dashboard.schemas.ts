import { z } from '../../docs/zod.js';

export const ReportPeriodSchema = z.enum(['month', 'quarter', 'year']);
export const ReportServiceTypeSchema = z.enum(['hotel', 'vehicle', 'restaurant', 'attraction', 'visa']);
export type ReportServiceType = z.output<typeof ReportServiceTypeSchema>;

/** Express/qs chỉ trả mảng khi key lặp lại ≥2 lần; 1 giá trị vẫn phải coi là mảng 1 phần tử. */
const toArray = (v: unknown) => (v === undefined ? undefined : Array.isArray(v) ? v : [v]);

export const ReportDashboardQuerySchema = z
  .object({
    period: ReportPeriodSchema,
    anchorDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    serviceTypes: z.preprocess(toArray, z.array(ReportServiceTypeSchema)).optional(),
  })
  .strict();
export type ReportDashboardQuery = z.output<typeof ReportDashboardQuerySchema>;

const id = () => z.string();

const ReportKpisSchema = z.object({
  quotesCount: z.number().int(),
  confirmedCount: z.number().int(),
  closeRatePct: z.number(),
  revenueUsd: z.number(),
  grossMarginUsd: z.number(),
  marginPct: z.number(),
  coveragePct: z.number(),
});

const MonthPointSchema = z.object({
  month: z.string(),
  label: z.string(),
  revenueUsd: z.number(),
  grossMarginUsd: z.number(),
  marginPct: z.number(),
  confirmedCount: z.number().int(),
});

const SegmentCloseRateSchema = z.object({
  segmentId: id(),
  sentCount: z.number().int(),
  confirmedCount: z.number().int(),
  closeRatePct: z.number(),
});

const SegmentMarkupSchema = z.object({
  segmentId: id(),
  targetMinPct: z.number(),
  targetMaxPct: z.number(),
  actualPct: z.number().nullable(),
  quotesCount: z.number().int(),
});

const RegionSchema = z.object({ id: id(), code: z.string(), name: z.string() });

const SeasonOutSchema = z.object({
  id: id(),
  code: z.string(),
  name: z.string(),
  type: z.enum(['peak', 'off_peak', 'shoulder', 'holiday']).nullable(),
  startDate: z.string(),
  endDate: z.string(),
  priority: z.number().int(),
  defaultSurchargePct: z.number(),
  disabled: z.boolean(),
});

const CoverageCellSchema = z.object({
  regionId: id(),
  seasonId: id(),
  suppliersTotal: z.number().int(),
  suppliersApproved: z.number().int(),
  pct: z.number(),
});

const CoverageGapSchema = z.object({
  supplierId: id(),
  supplierName: z.string(),
  regionId: id(),
  serviceType: ReportServiceTypeSchema,
});

const ReportQuoteRowSchema = z.object({
  id: id(),
  code: z.string(),
  partnerName: z.string(),
  segmentId: id(),
  ownerId: id(),
  ownerName: z.string(),
  status: z.enum(['draft', 'sent', 'under_review', 'confirmed', 'cancelled']),
  createdAt: z.string(),
  sentAt: z.string().nullable(),
  confirmedAt: z.string().nullable(),
  revenueUsd: z.number(),
  grossMarginUsd: z.number(),
  marginPct: z.number(),
});

export const ReportDashboardSchema = z
  .object({
    current: ReportKpisSchema,
    previous: ReportKpisSchema,
    periodLabel: z.string(),
    range: z.object({ from: z.string(), to: z.string() }),
    monthly: z.array(MonthPointSchema),
    closeBySegment: z.array(SegmentCloseRateSchema),
    coverage: z.object({
      regions: z.array(RegionSchema),
      seasons: z.array(SeasonOutSchema),
      cells: z.array(CoverageCellSchema),
    }),
    coverageSeason: SeasonOutSchema.nullable(),
    coverageGaps: z.array(CoverageGapSchema),
    markup: z.array(SegmentMarkupSchema),
    quotes: z.array(ReportQuoteRowSchema),
    marginFloorPct: z.number().nullable(),
  })
  .openapi('ReportDashboard');
export type ReportDashboard = z.output<typeof ReportDashboardSchema>;
