import type { Executor } from '../../db/database.js';
import type { Insertable } from 'kysely';
import type { GroupIntakeDocument } from '../../db/generated/db.js';
export const intakeRepository = {
  documents: (db: Executor, groupId: number) =>
    db
      .selectFrom('groupIntakeDocument')
      .select(['id', 'name', 'mimeType', 'size', 'kind', 'uploadedBy', 'createdAt'])
      .where('groupId', '=', groupId)
      .orderBy('id', 'desc')
      .execute(),
  document: (db: Executor, groupId: number, id: number) =>
    db
      .selectFrom('groupIntakeDocument as d')
      .innerJoin('groupIntakeContent as c', 'c.documentId', 'd.id')
      .selectAll('d')
      .select('c.contentBase64')
      .where('d.groupId', '=', groupId)
      .where('d.id', '=', id)
      .executeTakeFirst(),
  insert: async (db: Executor, metadata: Insertable<GroupIntakeDocument>, contentBase64: string) => {
    const doc = await db
      .insertInto('groupIntakeDocument')
      .values(metadata)
      .returning('id')
      .executeTakeFirstOrThrow();
    await db.insertInto('groupIntakeContent').values({ documentId: doc.id, contentBase64 }).execute();
    return doc;
  },
};
