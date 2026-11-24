import type { Executor } from '../../db/database.js';

export interface NewFeedback {
  quotationId: number;
  source: string;
  submittedAtText: string | null;
  respondentName: string | null;
  nationality: string | null;
  recommendScore: number | null;
  bestComment: string | null;
  improveComment: string | null;
  contactConsent: boolean | null;
  responseHash: string;
  importedBy: number;
}

export const feedbackRepository = {
  findQuotation: (db: Executor, id: number) =>
    db
      .selectFrom('quotation')
      .select(['id', 'quotationNumber', 'status', 'fulfilmentStage', 'createdBy'])
      .where('id', '=', id)
      .where('deletedAt', 'is', null)
      .executeTakeFirst(),

  /** Mã băm đã có của báo giá, trong danh sách cần kiểm (để đánh dấu dòng trùng khi xem trước). */
  async existingHashes(db: Executor, quotationId: number, hashes: string[]): Promise<Set<string>> {
    if (hashes.length === 0) return new Set();
    const rows = await db
      .selectFrom('quotationFeedback')
      .select('responseHash')
      .where('quotationId', '=', quotationId)
      .where('responseHash', 'in', hashes)
      .execute();
    return new Set(rows.map((r) => r.responseHash));
  },

  /** Chèn một phản hồi; trùng (quotation_id, response_hash) thì bỏ qua và trả undefined. */
  insertFeedback: (db: Executor, row: NewFeedback) =>
    db
      .insertInto('quotationFeedback')
      .values(row)
      .onConflict((oc) => oc.columns(['quotationId', 'responseHash']).doNothing())
      .returning('id')
      .executeTakeFirst(),

  async insertScores(db: Executor, rows: { feedbackId: number; criterionCode: string; rating: number }[]) {
    if (rows.length === 0) return;
    await db.insertInto('quotationFeedbackScore').values(rows).execute();
  },

  list: (db: Executor, quotationId: number) =>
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
      .where('quotationId', '=', quotationId)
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
