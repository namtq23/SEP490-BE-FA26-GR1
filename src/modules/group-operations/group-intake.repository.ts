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
  /** id → SHA-256 của tài liệu trong đoàn — để bắt cùng một ảnh tải lên hai lần rồi gắn cho hai khách. */
  documentHashes: async (db: Executor, groupId: number) =>
    new Map(
      (
        await db
          .selectFrom('groupIntakeDocument')
          .select(['id', 'sha256'])
          .where('groupId', '=', groupId)
          .execute()
      ).map((d) => [Number(d.id), d.sha256] as const),
    ),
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
