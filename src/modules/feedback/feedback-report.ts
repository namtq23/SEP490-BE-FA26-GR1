/**
 * UC-D08: gộp phản hồi thành điểm theo tour, đối tác, tháng (kết thúc tour) và tiêu chí. Hàm thuần để test
 * không cần DB; dữ liệu đọc ở feedback-report.repository.ts.
 */

export interface ReportResponse {
  feedbackId: number;
  recommendScore: number | null;
  quotationId: number;
  quotationNumber: string;
  endDate: string;
  tourName: string;
  partnerAgentId: number;
  partnerName: string;
}

export interface ReportScore {
  feedbackId: number;
  criterionCode: string;
  rating: number;
}

export interface ScoreGroup {
  responses: number;
  averages: Record<string, number | null>;
  overall: number | null;
  averageRecommend: number | null;
}

const round2 = (n: number) => Math.round(n * 100) / 100;
const mean = (xs: number[]) => (xs.length ? round2(xs.reduce((a, b) => a + b, 0) / xs.length) : null);

/** Điểm của một nhóm phản hồi. `codes` = các tiêu chí hiện trong báo cáo (luôn có khoá, null khi chưa ai chấm). */
export function scoreGroup(
  rows: ReportResponse[],
  ratingsOf: Map<number, ReportScore[]>,
  codes: string[],
): ScoreGroup {
  const byCode = new Map<string, number[]>(codes.map((c) => [c, []]));
  const all: number[] = [];
  for (const r of rows)
    for (const s of ratingsOf.get(r.feedbackId) ?? []) {
      byCode.get(s.criterionCode)?.push(s.rating);
      all.push(s.rating);
    }
  return {
    responses: rows.length,
    averages: Object.fromEntries(codes.map((c) => [c, mean(byCode.get(c) ?? [])])),
    overall: mean(all),
    averageRecommend: mean(rows.map((r) => r.recommendScore).filter((v): v is number => v !== null)),
  };
}

function groupBy<K>(rows: ReportResponse[], key: (r: ReportResponse) => K) {
  const map = new Map<K, ReportResponse[]>();
  for (const r of rows) map.set(key(r), [...(map.get(key(r)) ?? []), r]);
  return map;
}

const distinctQuotations = (rows: ReportResponse[]) => new Set(rows.map((r) => r.quotationId)).size;

/** Gom mọi nhóm của báo cáo. Đối tác sắp theo điểm chung tăng dần (kém nhất lên đầu), tháng mới nhất trước. */
export function buildFeedbackReport(rows: ReportResponse[], scores: ReportScore[], codes: string[]) {
  const ratingsOf = new Map<number, ReportScore[]>();
  for (const s of scores) ratingsOf.set(s.feedbackId, [...(ratingsOf.get(s.feedbackId) ?? []), s]);
  const score = (group: ReportResponse[]) => scoreGroup(group, ratingsOf, codes);
  const worstFirst = (a: ScoreGroup, b: ScoreGroup) => (a.overall ?? Infinity) - (b.overall ?? Infinity);

  const byTour = [...groupBy(rows, (r) => r.quotationId).values()].map((g) => {
    const first = g[0]!;
    return {
      quotationId: first.quotationId,
      quotationNumber: first.quotationNumber,
      tourName: first.tourName,
      partnerName: first.partnerName,
      endDate: first.endDate,
      ...score(g),
    };
  });

  const byPartner = [...groupBy(rows, (r) => r.partnerAgentId).values()]
    .map((g) => ({
      partnerAgentId: g[0]!.partnerAgentId,
      partnerName: g[0]!.partnerName,
      quotations: distinctQuotations(g),
      ...score(g),
    }))
    .sort(worstFirst);

  const byMonth = [...groupBy(rows, (r) => r.endDate.slice(0, 7)).entries()]
    .map(([month, g]) => ({ month, quotations: distinctQuotations(g), ...score(g) }))
    .sort((a, b) => b.month.localeCompare(a.month));

  return { total: { quotations: distinctQuotations(rows), ...score(rows) }, byTour, byPartner, byMonth };
}

/** `YYYY-MM` → ngày đầu tháng; `next` = ngày đầu tháng liền sau (mốc không lấy). */
export function monthStart(month: string, next = false): string {
  const [y, m] = month.split('-').map(Number) as [number, number];
  const d = new Date(Date.UTC(y, m - 1 + (next ? 1 : 0), 1));
  return d.toISOString().slice(0, 10);
}
