import type { Executor } from '../../db/database.js';

const CRITERION_COLUMNS = ['id', 'code', 'nameVi', 'nameEn', 'nameZh', 'sortOrder', 'isActive'] as const;

export const feedbackSettingsRepository = {
  /** Mọi tiêu chí theo thứ tự trên form; `activeOnly` khi dựng câu hỏi cho form. */
  listCriteria: (db: Executor, activeOnly = false) => {
    let q = db.selectFrom('feedbackCriterion').select(CRITERION_COLUMNS);
    if (activeOnly) q = q.where('isActive', '=', true);
    return q.orderBy('sortOrder').orderBy('id').execute();
  },

  findCriterion: (db: Executor, id: number) =>
    db.selectFrom('feedbackCriterion').select(CRITERION_COLUMNS).where('id', '=', id).executeTakeFirst(),

  findCriterionByCode: (db: Executor, code: string) =>
    db.selectFrom('feedbackCriterion').select('id').where('code', '=', code).executeTakeFirst(),

  async nextSortOrder(db: Executor): Promise<number> {
    const row = await db
      .selectFrom('feedbackCriterion')
      .select((eb) => eb.fn.max('sortOrder').as('maxOrder'))
      .executeTakeFirst();
    return Number(row?.maxOrder ?? 0) + 1;
  },

  insertCriterion: (
    db: Executor,
    row: { code: string; nameVi: string; nameEn: string; nameZh: string; sortOrder: number },
  ) => db.insertInto('feedbackCriterion').values(row).returning(CRITERION_COLUMNS).executeTakeFirstOrThrow(),

  updateCriterion: (
    db: Executor,
    id: number,
    patch: Partial<{ nameVi: string; nameEn: string; nameZh: string; isActive: boolean }>,
  ) =>
    db
      .updateTable('feedbackCriterion')
      .set(patch)
      .where('id', '=', id)
      .returning(CRITERION_COLUMNS)
      .executeTakeFirstOrThrow(),

  setSortOrder: (db: Executor, id: number, sortOrder: number) =>
    db.updateTable('feedbackCriterion').set({ sortOrder }).where('id', '=', id).execute(),

  listForms: (db: Executor) =>
    db.selectFrom('feedbackForm').select(['source', 'formUrl', 'prefillUrl', 'updatedAt']).execute(),

  upsertForm: (
    db: Executor,
    row: { source: string; formUrl: string; prefillUrl: string | null; updatedBy: number },
  ) =>
    db
      .insertInto('feedbackForm')
      .values(row)
      .onConflict((oc) =>
        oc.column('source').doUpdateSet({
          formUrl: row.formUrl,
          prefillUrl: row.prefillUrl,
          updatedBy: row.updatedBy,
          updatedAt: new Date(),
        }),
      )
      .execute(),

  deleteForm: (db: Executor, source: string) =>
    db.deleteFrom('feedbackForm').where('source', '=', source).execute(),
};

export type FeedbackSettingsRepository = typeof feedbackSettingsRepository;
