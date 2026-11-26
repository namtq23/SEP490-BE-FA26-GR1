import { sql } from 'kysely';
import type { Executor } from '../../db/database.js';

/** Giữ hội thoại hỏi đáp 180 ngày (quyết định BE-AQA Q3). */
export const CONVERSATION_RETENTION_DAYS = 180;

export const aiConversationRepository = {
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
