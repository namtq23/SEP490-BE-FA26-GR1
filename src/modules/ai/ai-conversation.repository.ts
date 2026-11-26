import { sql } from 'kysely';
import type { Executor } from '../../db/database.js';

/** Giữ hội thoại hỏi đáp 180 ngày (quyết định BE-AQA Q3). */
export const CONVERSATION_RETENTION_DAYS = 180;

export interface MessageInsert {
  conversationId: number;
  question: string;
  intent: string;
  answer: string;
  notFound: boolean;
  citations: unknown[];
  confidence: number | null;
}

export const aiConversationRepository = {
  create: (db: Executor, v: { userId: number; scope: Record<string, unknown> }) =>
    db
      .insertInto('aiConversation')
      .values({ userId: v.userId, scope: JSON.stringify(v.scope) })
      .returning(['id', 'scope'])
      .executeTakeFirstOrThrow(),

  /** Hội thoại của đúng người tạo (người khác → undefined, phía gọi trả 404). */
  findOwned: (db: Executor, id: number, userId: number) =>
    db
      .selectFrom('aiConversation')
      .select(['id', 'userId', 'scope', 'createdAt'])
      .where('id', '=', id)
      .where('userId', '=', userId)
      .executeTakeFirst(),

  /** `limit` câu gần nhất, cũ trước — ngữ cảnh để viết lại câu hỏi tiếp theo. */
  recentMessages: async (db: Executor, conversationId: number, limit = 3) =>
    (
      await db
        .selectFrom('aiMessage')
        .select(['id', 'question', 'answer'])
        .where('conversationId', '=', conversationId)
        .orderBy('id', 'desc')
        .limit(limit)
        .execute()
    ).reverse(),

  insertMessage: (db: Executor, v: MessageInsert) =>
    db
      .insertInto('aiMessage')
      .values({
        conversationId: v.conversationId,
        question: v.question,
        intent: v.intent,
        answer: v.answer,
        notFound: v.notFound,
        citations: JSON.stringify(v.citations),
        confidence: v.confidence,
      })
      .returning('id')
      .executeTakeFirstOrThrow(),

  /**
   * Xoá hội thoại không có hoạt động (câu hỏi mới nhất, hoặc lúc tạo nếu chưa có câu nào) quá `days` ngày.
   * Tin nhắn xoá theo ON DELETE CASCADE. Trả số hội thoại đã xoá.
   */
  async purgeInactive(db: Executor, days = CONVERSATION_RETENTION_DAYS): Promise<number> {
    const rows = await db
      .deleteFrom('aiConversation as c')
      .where(
        sql<Date>`coalesce((select max(m.created_at) from bbk_travel.ai_message m where m.conversation_id = c.id), c.created_at)`,
        '<',
        sql<Date>`now() - make_interval(days => ${days})`,
      )
      .returning('c.id')
      .execute();
    return rows.length;
  },
};

export type AiConversationRepository = typeof aiConversationRepository;
