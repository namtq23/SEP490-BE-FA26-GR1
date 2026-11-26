import type { Executor } from '../../db/database.js';

/** Bộ lọc báo cáo feedback (UC-D08): theo tháng kết thúc tour và theo đối tác. */
export interface FeedbackReportFilter {
  /** Ngày đầu tháng `from` (YYYY-MM-01), so với ngày kết thúc tour. */
  fromDate?: string;
  /** Ngày đầu tháng liền sau `to` (không lấy ngày này). */
  toDateExclusive?: string;
  partnerAgentId?: number;
}

export const feedbackReportRepository = {
  /** Mỗi phản hồi một dòng, kèm báo giá, tour và đối tác. */
  responses: (db: Executor, f: FeedbackReportFilter) => {
    let q = db
      .selectFrom('quotationFeedback as f')
      .innerJoin('quotation as q', 'q.id', 'f.quotationId')
      .innerJoin('tour as t', 't.id', 'q.tourId')
      .innerJoin('partnerAgent as p', 'p.id', 'q.partnerAgentId')
      .select([
        'f.id as feedbackId',
        'f.recommendScore as recommendScore',
        'q.id as quotationId',
        'q.quotationNumber as quotationNumber',
        'q.endDate as endDate',
        't.name as tourName',
        'p.id as partnerAgentId',
        'p.name as partnerName',
      ])
      .where('q.deletedAt', 'is', null);
    if (f.fromDate) q = q.where('q.endDate', '>=', f.fromDate);
    if (f.toDateExclusive) q = q.where('q.endDate', '<', f.toDateExclusive);
    if (f.partnerAgentId) q = q.where('q.partnerAgentId', '=', f.partnerAgentId);
    return q.orderBy('q.endDate', 'desc').orderBy('f.id').execute();
  },

  async scores(db: Executor, feedbackIds: number[]) {
    if (feedbackIds.length === 0) return [];
    return db
      .selectFrom('quotationFeedbackScore')
      .select(['feedbackId', 'criterionCode', 'rating'])
      .where('feedbackId', 'in', feedbackIds)
      .execute();
  },

  /**
   * Đoàn đã "Hoàn tất" mà không có phản hồi nào, kèm lý do ghi lúc hoàn tất (UC-D07).
   * Lý do lấy từ lần chuyển sang DONE gần nhất trong lịch sử trạng thái đoàn.
   */
  completedWithoutFeedback: (db: Executor, f: FeedbackReportFilter) => {
    let q = db
      .selectFrom('travelGroup as g')
      .innerJoin('quotation as q', 'q.id', 'g.quotationId')
      .innerJoin('partnerAgent as p', 'p.id', 'g.partnerAgentId')
      .innerJoin('tour as t', 't.id', 'g.tourId')
      .select((eb) => [
        'q.id as quotationId',
        'q.quotationNumber as quotationNumber',
        'g.id as groupId',
        'g.endDate as endDate',
        'g.completedAt as completedAt',
        't.name as tourName',
        'p.name as partnerName',
        eb
          .selectFrom('groupStatusHistory as h')
          .select('h.reason')
          .whereRef('h.groupId', '=', 'g.id')
          .where('h.toStatus', '=', 'DONE')
          .orderBy('h.createdAt', 'desc')
          .limit(1)
          .as('reason'),
      ])
      .where('q.deletedAt', 'is', null)
      .where('g.status', '=', 'DONE')
      .where((eb) =>
        eb.not(
          eb.exists(
            eb.selectFrom('quotationFeedback as f').select('f.id').whereRef('f.groupId', '=', 'g.id'),
          ),
        ),
      );
    if (f.fromDate) q = q.where('g.endDate', '>=', f.fromDate);
    if (f.toDateExclusive) q = q.where('g.endDate', '<', f.toDateExclusive);
    if (f.partnerAgentId) q = q.where('g.partnerAgentId', '=', f.partnerAgentId);
    return q.orderBy('g.completedAt', 'desc').execute();
  },
};

export type FeedbackReportRepository = typeof feedbackReportRepository;
