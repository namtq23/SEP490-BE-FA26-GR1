import type { Kysely, Transaction } from 'kysely';
import type { DB } from '../../db/generated/db.js';

export const surveysRepository = {
  listCriteria: (db: Kysely<DB>) =>
    db
      .selectFrom('surveyCriteria')
      .selectAll()
      .where('isActive', '=', true)
      .orderBy('sortOrder', 'asc')
      .execute(),

  findSupplierById: (db: Kysely<DB>, id: number) =>
    db.selectFrom('supplier').select(['id', 'name']).where('id', '=', id).executeTakeFirst(),

  findAllSurveys: (db: Kysely<DB>) =>
    db
      .selectFrom('surveys')
      .select(['id', 'supplierId', 'surveyDate', 'status'])
      .orderBy('surveyDate', 'desc')
      .orderBy('id', 'desc')
      .execute(),

  findBySupplier: (db: Kysely<DB>, supplierId: number) =>
    db
      .selectFrom('surveys')
      .leftJoin('appUser as surveyor', 'surveyor.id', 'surveys.surveyorId')
      .select([
        'surveys.id',
        'surveys.supplierId',
        'surveys.surveyDate',
        'surveys.surveyorId',
        'surveys.status',
        'surveys.generalNote',
        'surveys.submittedAt',
        'surveys.reviewerId',
        'surveys.reviewedAt',
        'surveys.reviewComment',
        'surveys.createdAt',
        'surveys.updatedAt',
        'surveyor.firstName as surveyorFirstName',
        'surveyor.lastName as surveyorLastName',
      ])
      .where('surveys.supplierId', '=', supplierId)
      .orderBy('surveys.surveyDate', 'desc')
      .orderBy('surveys.id', 'desc')
      .execute(),

  findById: (db: Kysely<DB>, id: number) =>
    db
      .selectFrom('surveys')
      .leftJoin('supplier', 'supplier.id', 'surveys.supplierId')
      .leftJoin('appUser as surveyor', 'surveyor.id', 'surveys.surveyorId')
      .leftJoin('appUser as reviewer', 'reviewer.id', 'surveys.reviewerId')
      .select([
        'surveys.id',
        'surveys.supplierId',
        'surveys.surveyDate',
        'surveys.surveyorId',
        'surveys.status',
        'surveys.generalNote',
        'surveys.submittedAt',
        'surveys.reviewerId',
        'surveys.reviewedAt',
        'surveys.reviewComment',
        'surveys.createdAt',
        'surveys.updatedAt',
        'supplier.name as supplierName',
        'surveyor.firstName as surveyorFirstName',
        'surveyor.lastName as surveyorLastName',
        'reviewer.firstName as reviewerFirstName',
        'reviewer.lastName as reviewerLastName',
      ])
      .where('surveys.id', '=', id)
      .executeTakeFirst(),

  findScoresBySurveyIds: (db: Kysely<DB>, surveyIds: number[]) => {
    if (surveyIds.length === 0) return Promise.resolve([]);
    return db
      .selectFrom('surveyScores')
      .selectAll()
      .where('surveyId', 'in', surveyIds)
      .execute();
  },

  findPrevious: (db: Kysely<DB>, supplierId: number, beforeDate: Date, excludeId?: number) => {
    let q = db
      .selectFrom('surveys')
      .leftJoin('appUser as surveyor', 'surveyor.id', 'surveys.surveyorId')
      .select([
        'surveys.id',
        'surveys.supplierId',
        'surveys.surveyDate',
        'surveys.surveyorId',
        'surveys.status',
        'surveys.generalNote',
        'surveys.submittedAt',
        'surveys.reviewerId',
        'surveys.reviewedAt',
        'surveys.reviewComment',
        'surveys.createdAt',
        'surveys.updatedAt',
        'surveyor.firstName as surveyorFirstName',
        'surveyor.lastName as surveyorLastName',
      ])
      .where('surveys.supplierId', '=', supplierId)
      .where('surveys.status', '!=', 'draft')
      .where('surveys.surveyDate', '<=', beforeDate);

    if (excludeId !== undefined) {
      q = q.where('surveys.id', '!=', excludeId);
    }

    return q.orderBy('surveys.surveyDate', 'desc').orderBy('surveys.id', 'desc').executeTakeFirst();
  },

  createSurvey: (
    trx: Transaction<DB>,
    data: { supplierId: number; surveyDate: Date; surveyorId: number; generalNote: string | null },
  ) =>
    trx
      .insertInto('surveys')
      .values({
        supplierId: data.supplierId,
        surveyDate: data.surveyDate,
        surveyorId: data.surveyorId,
        generalNote: data.generalNote,
        status: 'draft',
      })
      .returningAll()
      .executeTakeFirstOrThrow(),

  updateSurvey: (
    trx: Transaction<DB>,
    id: number,
    data: Partial<{ surveyDate: Date; generalNote: string | null; status: string; submittedAt: Date; reviewerId: number; reviewedAt: Date; reviewComment: string }>,
  ) =>
    trx
      .updateTable('surveys')
      .set({ ...data, updatedAt: new Date() })
      .where('id', '=', id)
      .returningAll()
      .executeTakeFirstOrThrow(),

  replaceScores: async (
    trx: Transaction<DB>,
    surveyId: number,
    scores: Array<{
      criterionId: string;
      score: number | null;
      note?: string;
      criterionName?: string;
      criterionDetail?: string;
      isCustom?: boolean;
    }>,
  ) => {
    await trx.deleteFrom('surveyScores').where('surveyId', '=', surveyId).execute();
    if (scores.length === 0) return [];
    return trx
      .insertInto('surveyScores')
      .values(
        scores.map((s) => ({
          surveyId,
          criterionId: s.criterionId,
          score: s.score,
          note: s.note ?? null,
          criterionName: s.criterionName ?? null,
          criterionDetail: s.criterionDetail ?? null,
          isCustom: s.isCustom ?? false,
        })),
      )
      .returningAll()
      .execute();
  },
};
