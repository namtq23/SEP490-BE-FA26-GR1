import type { Executor } from '../../db/database.js';
import { quotationPricingContextRepository } from '../quotations/quotation-pricing-context.repository.js';
import type {
  DashboardQuotationRow,
  ReportsDashboardRepository,
  SupplierRegionRow,
} from './reports-dashboard.repository.js';
import { reportsDashboardRepository } from './reports-dashboard.repository.js';
import type { ReportDashboard, ReportDashboardQuery, ReportServiceType } from './reports-dashboard.schemas.js';

const addDays = (date: string, n: number) => {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};

/** Trạng thái hiển thị cho FE, khớp đúng cách màn Báo giá đang quy đổi (ARCHIVED bị loại từ truy vấn). */
const STATUS_MAP: Record<Exclude<DashboardQuotationRow['status'], never>, string> = {
  DRAFT: 'draft',
  READY: 'draft',
  SENT: 'sent',
  UNDER_REVIEW: 'under_review',
  CONFIRMED: 'confirmed',
  CANCELLED: 'cancelled',
};

export interface PeriodRange {
  from: string;
  to: string;
  label: string;
}

/** Kỳ báo cáo chứa `anchor`: Tháng · Quý · Năm (giờ UTC = giờ lịch, không lệch ngày). */
export function periodRange(period: ReportDashboardQuery['period'], anchor: string): PeriodRange {
  const d = new Date(`${anchor}T00:00:00Z`);
  const y = d.getUTCFullYear();
  const m = d.getUTCMonth();
  const startMonth = period === 'month' ? m : period === 'quarter' ? m - (m % 3) : 0;
  const months = period === 'month' ? 1 : period === 'quarter' ? 3 : 12;
  const from = new Date(Date.UTC(y, startMonth, 1)).toISOString().slice(0, 10);
  const to = addDays(new Date(Date.UTC(y, startMonth + months, 1)).toISOString().slice(0, 10), -1);
  const label =
    period === 'month'
      ? `Tháng ${m + 1}/${y}`
      : period === 'quarter'
        ? `Quý ${Math.floor(m / 3) + 1}/${y}`
        : `Năm ${y}`;
  return { from, to, label };
}

export const previousAnchor = (period: ReportDashboardQuery['period'], anchor: string) =>
  addDays(periodRange(period, anchor).from, -1);

/** Các tháng hiển thị trên biểu đồ: 6 tháng tới hết kỳ (Năm: 12 tháng của năm). */
function chartMonths(period: ReportDashboardQuery['period'], range: PeriodRange): string[] {
  const end = new Date(`${range.to}T00:00:00Z`);
  const count = period === 'year' ? 12 : 6;
  return Array.from({ length: count }, (_, i) => {
    const d = new Date(Date.UTC(end.getUTCFullYear(), end.getUTCMonth() - (count - 1 - i), 1));
    return d.toISOString().slice(0, 7);
  });
}

const monthRange = (month: string) => {
  const from = `${month}-01`;
  const next = new Date(`${from}T00:00:00Z`);
  next.setUTCMonth(next.getUTCMonth() + 1);
  return { from, to: addDays(next.toISOString().slice(0, 10), -1) };
};

const inRange = (value: string | null, r: { from: string; to: string }) =>
  !!value && value.slice(0, 10) >= r.from && value.slice(0, 10) <= r.to;

/**
 * Doanh thu/giá vốn quy USD của một báo giá, khớp đúng cách màn Danh sách báo giá đang quy đổi
 * (`quotation-list.api.ts`): tiền tệ là USD, hoặc tiền cơ sở là USD thì nhân tỷ giá; khác thì bỏ qua
 * (không quy đổi được) — một hạn chế đã biết, không chặn cả báo cáo vì một báo giá lệch tiền tệ.
 */
function usd(amount: number, q: Pick<DashboardQuotationRow, 'currencyCode' | 'exchangeRateBaseCurrency' | 'exchangeRate'>) {
  if (q.currencyCode === 'USD') return amount;
  if (q.exchangeRateBaseCurrency === 'USD') return amount * q.exchangeRate;
  return null;
}

interface Figures {
  revenueUsd: number;
  costUsd: number;
}
type FiguresOf = (q: DashboardQuotationRow) => Figures | null;

const pct = (part: number, whole: number) => (whole > 0 ? (part / whole) * 100 : 0);

function regionOf(s: SupplierRegionRow): { id: string; code: string; name: string } | null {
  if (s.areaId !== null) return { id: `aa-${s.areaId}`, code: s.areaCode ?? '', name: s.areaName ?? '' };
  if (s.vehicleRegionId !== null)
    return { id: `vr-${s.vehicleRegionId}`, code: s.vehicleRegionCode ?? '', name: s.vehicleRegionName ?? '' };
  if (s.countryId != null)
    return { id: `co-${s.countryId}`, code: s.countryCode ?? '', name: s.countryName ?? '' };
  return null;
}

const SUPPLIER_SERVICE_TYPE: Record<string, ReportServiceType> = {
  ACCOMMODATION: 'hotel',
  TRANSPORT: 'vehicle',
  VISA: 'visa',
  DINING: 'restaurant',
  ATTRACTION: 'attraction',
};

export function createReportsDashboardService(deps: { db: Executor; repo?: ReportsDashboardRepository }) {
  const repo = deps.repo ?? reportsDashboardRepository;

  async function kpis(
    quotes: DashboardQuotationRow[],
    range: PeriodRange,
    figuresOf: FiguresOf,
    coveragePctForSeason: number,
  ) {
    const quotesCount = quotes.filter((q) => q.versionNumber === 1 && inRange(q.createdAt, range)).length;
    const sent = quotes.filter((q) => inRange(q.sentAt, range));
    const confirmedOfSent = sent.filter((q) => q.status === 'CONFIRMED').length;
    const confirmed = quotes.filter((q) => q.status === 'CONFIRMED' && inRange(q.confirmedAt, range));
    const figs = confirmed.map(figuresOf).filter((f): f is Figures => f !== null);
    const revenueUsd = figs.reduce((s, f) => s + f.revenueUsd, 0);
    const grossMarginUsd = figs.reduce((s, f) => s + f.revenueUsd - f.costUsd, 0);
    return {
      quotesCount,
      confirmedCount: confirmed.length,
      closeRatePct: pct(confirmedOfSent, sent.length),
      revenueUsd,
      grossMarginUsd,
      marginPct: revenueUsd > 0 ? (grossMarginUsd / revenueUsd) * 100 : 0,
      coveragePct: coveragePctForSeason,
    };
  }

  return {
    async dashboard(query: ReportDashboardQuery): Promise<ReportDashboard> {
      const { period, anchorDate, serviceTypes } = query;
      const range = periodRange(period, anchorDate);
      const prevRange = periodRange(period, previousAnchor(period, anchorDate));
      const months = chartMonths(period, range);
      const windowFrom = months[0] + '-01' < prevRange.from ? months[0] + '-01' : prevRange.from;

      const [quotes, segments, seasons, suppliersRaw, sheets, marginFloorPct] = await Promise.all([
        repo.quotations(deps.db, windowFrom),
        repo.segments(deps.db),
        repo.seasons(deps.db),
        repo.suppliers(deps.db),
        repo.approvedSheets(deps.db),
        quotationPricingContextRepository.marginFloorPct(deps.db, range.to),
      ]);

      // Phạm vi bộ phận: báo giá có ít nhất một dòng thuộc loại dịch vụ của bộ phận; doanh thu/giá vốn
      // = tổng các dòng đó (đơn giản hơn tỷ trọng tính lại của mock, nhưng là số thật từ dòng báo giá).
      let figuresOf: FiguresOf;
      if (serviceTypes?.length) {
        const figuresByQuotationId = new Map<number, { revenue: number; cost: number }>();
        const rows = await repo.itemFiguresByServiceType(
          deps.db,
          quotes.map((q) => q.id),
          serviceTypes,
        );
        for (const r of rows) figuresByQuotationId.set(r.quotationId, r);
        figuresOf = (q) => {
          const hit = figuresByQuotationId.get(q.id);
          if (!hit) return null;
          const revenueUsd = usd(hit.revenue, q);
          const costUsd = usd(hit.cost, q);
          return revenueUsd === null || costUsd === null ? null : { revenueUsd, costUsd };
        };
      } else {
        figuresOf = (q) => {
          const revenueUsd = usd(q.totalAmount, q);
          const costUsd = usd(q.totalCostAmount, q);
          return revenueUsd === null || costUsd === null ? null : { revenueUsd, costUsd };
        };
      }
      const included = (q: DashboardQuotationRow) => figuresOf(q) !== null;
      const scopedQuotes = quotes.filter(included);

      // Lưới độ phủ: % NCC (đúng loại dịch vụ đang khoá, nếu có) của mỗi khu vực có bảng Đã duyệt/hết hạn.
      const approvedKey = new Set(sheets.map((s) => `${s.supplierId}:${s.seasonId}`));
      const suppliers = suppliersRaw
        .filter((s) => !serviceTypes?.length || serviceTypes.includes(SUPPLIER_SERVICE_TYPE[s.serviceCategory]!))
        .map((s) => ({ ...s, region: regionOf(s), type: SUPPLIER_SERVICE_TYPE[s.serviceCategory]! }))
        .filter((s) => s.region !== null);

      const coverageSeasonsList = seasons
        .filter((s) => !s.disabled && s.endDate >= range.from)
        .sort((a, b) => a.startDate.localeCompare(b.startDate))
        .slice(0, 4);

      const cellsFor = (seasonList: typeof seasons) => {
        const cells: { regionId: string; seasonId: number; suppliersTotal: number; suppliersApproved: number; pct: number }[] =
          [];
        const regionsSeen = new Map<string, { id: string; code: string; name: string }>();
        for (const s of suppliers) if (s.region) regionsSeen.set(s.region.id, s.region);
        for (const region of regionsSeen.values()) {
          const inRegion = suppliers.filter((s) => s.region!.id === region.id);
          for (const season of seasonList) {
            const approved = inRegion.filter((s) => approvedKey.has(`${s.id}:${season.id}`)).length;
            cells.push({
              regionId: region.id,
              seasonId: season.id,
              suppliersTotal: inRegion.length,
              suppliersApproved: approved,
              pct: pct(approved, inRegion.length),
            });
          }
        }
        return { cells, regions: [...regionsSeen.values()] };
      };

      const { cells, regions } = cellsFor(coverageSeasonsList);

      // Mùa của thẻ "Độ phủ": mùa chứa ngày neo → mùa chứa ngày cuối kỳ → mùa kế tiếp bắt đầu trong/sau kỳ.
      const activeSeasons = seasons.filter((s) => !s.disabled);
      const seasonOn = (onDate: string) =>
        activeSeasons.find((s) => s.startDate <= onDate && s.endDate >= onDate) ?? null;
      const coverageSeason =
        seasonOn(anchorDate) ??
        seasonOn(range.to) ??
        [...activeSeasons].filter((s) => s.startDate >= range.from).sort((a, b) => a.startDate.localeCompare(b.startDate))[0] ??
        null;

      const coveragePctForSeason = coverageSeason
        ? (() => {
            const rows = cells.filter((c) => c.seasonId === coverageSeason.id);
            const total = rows.reduce((s, c) => s + c.suppliersTotal, 0);
            const ok = rows.reduce((s, c) => s + c.suppliersApproved, 0);
            return pct(ok, total);
          })()
        : 0;

      const current = await kpis(scopedQuotes, range, figuresOf, coveragePctForSeason);
      const previous = await kpis(
        scopedQuotes,
        prevRange,
        figuresOf,
        // Độ phủ không có khái niệm "kỳ trước" ý nghĩa (ảnh chụp hiện tại) — giữ cùng giá trị hiện tại.
        coveragePctForSeason,
      );

      const monthly = months.map((month) => {
        const r = monthRange(month);
        const confirmed = scopedQuotes.filter((q) => q.status === 'CONFIRMED' && inRange(q.confirmedAt, r));
        const figs = confirmed.map(figuresOf).filter((f): f is Figures => f !== null);
        const revenueUsd = figs.reduce((s, f) => s + f.revenueUsd, 0);
        const grossMarginUsd = figs.reduce((s, f) => s + f.revenueUsd - f.costUsd, 0);
        return {
          month,
          label: `${month.slice(5, 7)}/${month.slice(2, 4)}`,
          revenueUsd,
          grossMarginUsd,
          marginPct: pct(grossMarginUsd, revenueUsd),
          confirmedCount: confirmed.length,
        };
      });

      const sentInRange = scopedQuotes.filter((q) => inRange(q.sentAt, range));
      const closeBySegment = segments.map((s) => {
        const rows = sentInRange.filter((q) => q.marketSegmentId === s.id);
        const confirmedCount = rows.filter((q) => q.status === 'CONFIRMED').length;
        return {
          segmentId: String(s.id),
          sentCount: rows.length,
          confirmedCount,
          closeRatePct: pct(confirmedCount, rows.length),
        };
      });

      const confirmedInRange = scopedQuotes.filter((q) => q.status === 'CONFIRMED' && inRange(q.confirmedAt, range));
      const markup = segments.map((s) => {
        const figs = confirmedInRange
          .filter((q) => q.marketSegmentId === s.id)
          .map(figuresOf)
          .filter((f): f is Figures => f !== null);
        const cost = figs.reduce((t, f) => t + f.costUsd, 0);
        const revenue = figs.reduce((t, f) => t + f.revenueUsd, 0);
        return {
          segmentId: String(s.id),
          targetMinPct: s.markupMin ?? 0,
          targetMaxPct: s.markupMax ?? 0,
          actualPct: cost > 0 ? ((revenue - cost) / cost) * 100 : null,
          quotesCount: figs.length,
        };
      });

      const quoteWindow = { from: windowFrom, to: range.to };
      const quotesOut = scopedQuotes
        .filter((q) => inRange(q.createdAt, quoteWindow) || inRange(q.sentAt, quoteWindow) || inRange(q.confirmedAt, quoteWindow))
        .map((q) => {
          const f = q.status === 'CONFIRMED' || q.status === 'SENT' ? figuresOf(q) : null;
          const revenueUsd = f?.revenueUsd ?? 0;
          const costUsd = f?.costUsd ?? 0;
          const gross = revenueUsd - costUsd;
          return {
            id: String(q.id),
            code: q.versionNumber > 1 ? `${q.quotationNumber} · Bản sửa ${q.versionNumber - 1}` : q.quotationNumber,
            partnerName: q.partnerName,
            segmentId: String(q.marketSegmentId),
            ownerId: String(q.createdBy),
            ownerName: q.ownerName,
            status: STATUS_MAP[q.status] as 'draft' | 'sent' | 'under_review' | 'confirmed' | 'cancelled',
            createdAt: q.createdAt,
            sentAt: q.sentAt,
            confirmedAt: q.confirmedAt,
            revenueUsd,
            grossMarginUsd: gross,
            marginPct: pct(gross, revenueUsd),
          };
        })
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt));

      const coverageGaps = coverageSeason
        ? suppliers
            .filter((s) => !approvedKey.has(`${s.id}:${coverageSeason.id}`))
            .map((s) => ({
              supplierId: String(s.id),
              supplierName: s.supplierName,
              regionId: s.region!.id,
              serviceType: s.type,
            }))
        : [];

      const SEASON_TYPE_MAP = {
        PEAK: 'peak',
        OFF_PEAK: 'off_peak',
        SHOULDER: 'shoulder',
        HOLIDAY: 'holiday',
      } as const;
      const season = (s: (typeof seasons)[number]) => ({
        id: String(s.id),
        code: s.code,
        name: s.name,
        type: SEASON_TYPE_MAP[s.seasonType as keyof typeof SEASON_TYPE_MAP] ?? null,
        startDate: s.startDate,
        endDate: s.endDate,
        priority: s.priority,
        defaultSurchargePct: s.defaultSurchargePct,
        disabled: s.disabled,
      });

      return {
        current,
        previous,
        periodLabel: range.label,
        range: { from: range.from, to: range.to },
        monthly,
        closeBySegment,
        coverage: {
          regions: regions.map((r) => ({ id: r.id, code: r.code, name: r.name })),
          seasons: coverageSeasonsList.map(season),
          cells: cells.map((c) => ({ ...c, seasonId: String(c.seasonId) })),
        },
        coverageSeason: coverageSeason ? season(coverageSeason) : null,
        coverageGaps,
        markup,
        quotes: quotesOut,
        marginFloorPct,
      };
    },
  };
}
export type ReportsDashboardService = ReturnType<typeof createReportsDashboardService>;
