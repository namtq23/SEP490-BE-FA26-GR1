import type { Executor } from '../../db/database.js';

export interface NewFeedback {
  quotationId: number;
  groupId: number;
  source: string;
  submittedAtText: string | null;
  respondentName: string | null;
  nationality: string | null;
  recommendScore: number | null;
  bestComment: string | null;
  improveComment: string | null;
  contactConsent: boolean | null;
  responseHash: string;
  importedBy: number | null;
}

export const feedbackRepository = {
  /** Báo giá kèm đoàn của nó (feedback gắn với đoàn; groupId null khi báo giá chưa xác nhận). */
  findQuotation: (db: Executor, id: number) =>
    db
      .selectFrom('quotation as q')
      .leftJoin('travelGroup as g', 'g.quotationId', 'q.id')
      .select([
        'q.id',
        'q.quotationNumber',
        'q.status',
        'q.createdBy',
        'g.id as groupId',
        'g.status as groupStatus',
      ])
      .where('q.id', '=', id)
      .where('q.deletedAt', 'is', null)
      .executeTakeFirst(),

  /** Mã băm đã có của đoàn, trong danh sách cần kiểm (để đánh dấu dòng trùng khi xem trước). */
  async existingHashes(db: Executor, groupId: number, hashes: string[]): Promise<Set<string>> {
    if (hashes.length === 0) return new Set();
    const rows = await db
      .selectFrom('quotationFeedback')
      .select('responseHash')
      .where('groupId', '=', groupId)
      .where('responseHash', 'in', hashes)
      .execute();
    return new Set(rows.map((r) => r.responseHash));
  },

  /** Chèn một phản hồi; trùng (group_id, response_hash) thì bỏ qua và trả undefined. */
  insertFeedback: (db: Executor, row: NewFeedback) =>
    db
      .insertInto('quotationFeedback')
      .values(row)
      .onConflict((oc) => oc.columns(['groupId', 'responseHash']).doNothing())
      .returning('id')
      .executeTakeFirst(),

  async insertScores(db: Executor, rows: { feedbackId: number; criterionCode: string; rating: number }[]) {
    if (rows.length === 0) return;
    await db.insertInto('quotationFeedbackScore').values(rows).execute();
  },

  list: (db: Executor, groupId: number) =>
    db
      .selectFrom('quotationFeedback')
      .select([
        'id',
        'source',
        'submittedAtText',
        'respondentName',
        'nationality',
        'recommendScore',
        'bestComment',
        'improveComment',
        'contactConsent',
        'importedAt',
      ])
      .where('groupId', '=', groupId)
      .orderBy('importedAt', 'desc')
      .orderBy('id', 'desc')
      .execute(),

  async scores(db: Executor, feedbackIds: number[]) {
    if (feedbackIds.length === 0) return [];
    return db
      .selectFrom('quotationFeedbackScore')
      .select(['feedbackId', 'criterionCode', 'rating'])
      .where('feedbackId', 'in', feedbackIds)
      .execute();
  },
};

export type FeedbackRepository = typeof feedbackRepository;
