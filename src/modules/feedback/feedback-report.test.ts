import { describe, expect, it } from 'vitest';
import { buildFeedbackReport, monthStart, type ReportResponse } from './feedback-report.js';

const row = (
  over: Partial<ReportResponse> & Pick<ReportResponse, 'feedbackId' | 'quotationId'>,
): ReportResponse => ({
  recommendScore: null,
  quotationNumber: `BG-${over.quotationId}`,
  endDate: '2026-10-20',
  tourName: 'Huế 2N1Đ',
  partnerAgentId: 1,
  partnerName: 'Đối tác A',
  ...over,
});

describe('buildFeedbackReport (UC-D08)', () => {
  const rows = [
    row({ feedbackId: 1, quotationId: 10, recommendScore: 9 }),
    row({ feedbackId: 2, quotationId: 10, recommendScore: 7 }),
    row({
      feedbackId: 3,
      quotationId: 20,
      partnerAgentId: 2,
      partnerName: 'Đối tác B',
      endDate: '2026-11-05',
    }),
  ];
  const scores = [
    { feedbackId: 1, criterionCode: 'GUIDE', rating: 5 },
    { feedbackId: 1, criterionCode: 'HOTEL', rating: 4 },
    { feedbackId: 2, criterionCode: 'GUIDE', rating: 3 },
    { feedbackId: 3, criterionCode: 'GUIDE', rating: 2 },
  ];
  const report = buildFeedbackReport(rows, scores, ['GUIDE', 'HOTEL', 'MEAL']);

  it('averages each criterion, keeps unrated criteria as null and counts responses', () => {
    expect(report.total).toEqual({
      quotations: 2,
      responses: 3,
      averages: { GUIDE: 3.33, HOTEL: 4, MEAL: null },
      overall: 3.5,
      averageRecommend: 8,
    });
  });

  it('groups by tour (quotation)', () => {
    const tour = report.byTour.find((t) => t.quotationId === 10)!;
    expect(tour).toMatchObject({ responses: 2, averages: { GUIDE: 4, HOTEL: 4, MEAL: null }, overall: 4 });
  });

  it('lists partners worst first so weak suppliers surface at the top', () => {
    expect(report.byPartner.map((p) => [p.partnerName, p.overall, p.quotations])).toEqual([
      ['Đối tác B', 2, 1],
      ['Đối tác A', 4, 1],
    ]);
  });

  it('groups by month of the tour end date, newest first', () => {
    expect(report.byMonth.map((m) => [m.month, m.responses])).toEqual([
      ['2026-11', 1],
      ['2026-10', 2],
    ]);
  });

  it('returns empty groups when there is no feedback', () => {
    const empty = buildFeedbackReport([], [], ['GUIDE']);
    expect(empty.total).toEqual({
      quotations: 0,
      responses: 0,
      averages: { GUIDE: null },
      overall: null,
      averageRecommend: null,
    });
    expect(empty.byTour).toEqual([]);
  });
});

describe('monthStart', () => {
  it('maps a month to its first day, and to the next month for an exclusive upper bound', () => {
    expect(monthStart('2026-11')).toBe('2026-11-01');
    expect(monthStart('2026-12', true)).toBe('2027-01-01');
  });
});
