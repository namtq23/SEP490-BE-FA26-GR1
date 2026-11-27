import type { Executor } from '../../db/database.js';

export const publicFeedbackRepository = {
  /** Đoàn theo token link form (kèm báo giá + tên tour để khách nhận ra chuyến). */
  byToken: (db: Executor, token: string) =>
    db
      .selectFrom('travelGroup as g')
      .innerJoin('tour as t', 't.id', 'g.tourId')
      .select([
        'g.id',
        'g.quotationId',
        'g.status',
        'g.startDate',
        'g.endDate',
        'g.name as groupName',
        't.name as tourName',
      ])
      .where('g.feedbackToken', '=', token)
      .executeTakeFirst(),

  /** Token của đoàn gắn với báo giá (màn đoàn / PDF HDV). */
  byQuotation: (db: Executor, quotationId: number) =>
    db
      .selectFrom('travelGroup')
      .select(['feedbackToken', 'status'])
      .where('quotationId', '=', quotationId)
      .executeTakeFirst(),
};

export type PublicFeedbackRepository = typeof publicFeedbackRepository;
