import { sql } from 'kysely';
import type { Executor } from '../../../db/database.js';
import { draftChanges, draftTrackingWindow, type TrackedDay } from './drafts-tracking.js';
export const draftsTrackingRepository = {
  async record(db: Executor, actorId: number, tourId: number, before: TrackedDay[], after: TrackedDay[]) {
    const changes = draftChanges(before, after);
    if (!changes.length) return 0;
    const draft = (
      await sql<{
        id: number;
        appliedAt: Date;
      }>`SELECT id,applied_at FROM itinerary_draft WHERE applied_tour_id=${tourId} ORDER BY applied_at DESC LIMIT 1`.execute(
        db,
      )
    ).rows[0];
    if (!draft || !draftTrackingWindow(draft.appliedAt)) return 0;
    for (const c of changes)
      await sql`INSERT INTO itinerary_draft_edit(draft_id,day_number,change,target_type,from_id,to_id,edited_by) VALUES(${draft.id},${c.day},${c.change},${c.type},${c.fromId},${c.toId},${actorId})`.execute(
        db,
      );
    return changes.length;
  },
  confirmed: (db: Executor, quotationId: number) =>
    sql`UPDATE itinerary_draft d SET confirmed_at=coalesce(d.confirmed_at,CURRENT_TIMESTAMP)
    FROM quotation q JOIN tour t ON t.id=q.tour_id WHERE q.id=${quotationId} AND q.status='CONFIRMED'
      AND d.applied_tour_id=coalesce(substring(t.code FROM '^QG-([0-9]+)-')::bigint,t.id)`.execute(db),
};
