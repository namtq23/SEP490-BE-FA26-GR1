import type { Executor } from '../../db/database.js';
import { buildFeedbackReport, monthStart } from './feedback-report.js';
import { feedbackReportRepository as repo } from './feedback-report.repository.js';
import type { FeedbackReportDto, FeedbackReportQuery } from './feedback-report.schemas.js';
import { feedbackSettingsRepository } from './feedback-settings.repository.js';

/** UC-D08: báo cáo feedback cho Tổng quản — chỉ đọc. */
export function createFeedbackReportService({ db }: { db: Executor }) {
  return {
    async report(query: FeedbackReportQuery): Promise<FeedbackReportDto> {
      const filter = {
        fromDate: query.from ? monthStart(query.from) : undefined,
        toDateExclusive: query.to ? monthStart(query.to, true) : undefined,
        partnerAgentId: query.partnerAgentId,
      };
      const [rows, skipped, criteria] = await Promise.all([
        repo.responses(db, filter),
        repo.completedWithoutFeedback(db, filter),
        feedbackSettingsRepository.listCriteria(db),
      ]);
      const scores = await repo.scores(
        db,
        rows.map((r) => r.feedbackId),
      );
      // Tiêu chí đang bật luôn có cột; tiêu chí đã tắt chỉ hiện khi còn điểm trong khoảng đang xem.
      const scored = new Set(scores.map((s) => s.criterionCode));
      const shown = criteria.filter((c) => c.isActive || scored.has(c.code));
      const codes = shown.map((c) => c.code);

      return {
        criteria: shown.map((c) => ({ code: c.code, name: c.nameVi })),
        ...buildFeedbackReport(rows, scores, codes),
        completedWithoutFeedback: skipped.map((q) => ({
          groupId: q.groupId,
          quotationId: q.quotationId,
          quotationNumber: q.quotationNumber,
          tourName: q.tourName,
          partnerName: q.partnerName,
          endDate: q.endDate,
          completedAt: q.completedAt ? new Date(q.completedAt).toISOString() : null,
          reason: q.reason ?? null,
        })),
      };
    },
  };
}
