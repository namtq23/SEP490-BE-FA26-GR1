import { sql } from 'kysely';
import type { Executor } from '../../db/database.js';

export const quotationHistoryRepository = {
  applied: (db: Executor, quotationNumber: string) =>
    db
      .selectFrom('quotationApplication as a')
      .innerJoin('quotation as q', (j) =>
        j
          .onRef('q.quotationNumber', '=', 'a.quotationNumber')
          .onRef('q.versionNumber', '=', 'a.versionNumber'),
      )
      .select('q.id')
      .where('a.quotationNumber', '=', quotationNumber)
      .where('q.status', '=', 'CONFIRMED')
      .where('q.deletedAt', 'is', null)
      .where('q.archivedAt', 'is', null)
      .executeTakeFirst(),
  select: (db: Executor, quotationNumber: string, versionNumber: number, actorId: number) =>
    db
      .insertInto('quotationApplication')
      .values({ quotationNumber, versionNumber, selectedBy: actorId })
      .onConflict((oc) =>
        oc
          .column('quotationNumber')
          .doUpdateSet({ versionNumber, selectedBy: actorId, selectedAt: sql`clock_timestamp()` })
          .where('quotationApplication.versionNumber', '!=', versionNumber),
      )
      .execute(),
  async lock(db: Executor, quotationNumber: string) {
    // Serialize version creation and confirmation across the quotation family.
    await sql`select pg_advisory_xact_lock(hashtextextended(${quotationNumber}, 0))`.execute(db);
  },
  list: (db: Executor, quotationNumber: string) =>
    db
      .selectFrom('quotation as q')
      .innerJoin('appUser as u', 'u.id', 'q.createdBy')
      .select([
        'q.id',
        'q.versionNumber',
        'q.versionReason',
        'q.status',
        'q.createdAt',
        'q.sentAt',
        'q.confirmedAt',
        'q.createdBy',
        'q.totalAmount',
        'q.currencyCode',
        'q.archivedAt',
        sql<string>`concat_ws(' ', u.last_name, u.middle_name, u.first_name)`.as('createdByName'),
      ])
      .where('q.quotationNumber', '=', quotationNumber)
      .where('q.deletedAt', 'is', null)
      .orderBy('q.versionNumber', 'desc')
      .execute(),
};

export function versionSummary<
  T extends { id: number; versionNumber: number; status: string; confirmedAt: unknown },
>(versions: T[], selectedId: number | null) {
  const latest = versions[0];
  return {
    latestVersionId: latest?.id ?? null,
    appliedVersionId: versions.some((v) => v.id === selectedId && v.status === 'CONFIRMED')
      ? selectedId
      : null,
    versions,
  };
}
