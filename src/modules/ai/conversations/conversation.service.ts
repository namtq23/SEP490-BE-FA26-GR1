import type { Executor } from '../../../db/database.js';
import type { TxRunner } from '../../../db/transaction.js';
import { NotFoundError } from '../../../shared/errors/index.js';
import { aiConversationRepository as repo } from '../ai-conversation.repository.js';

const toNumber = (v: unknown) => (v == null ? null : Number(v));
const toIso = (v: unknown) => (v instanceof Date ? v.toISOString() : String(v));

/**
 * BE-AQA-06 — xem lại hội thoại và chấm 👍/👎 (spec BE-AQA endpoints §2–3). Chỉ người tạo hội thoại xem/chấm được;
 * người khác nhận 404 (không lộ là hội thoại có tồn tại).
 */
export function createConversationService(deps: { db: Executor; runInTx: TxRunner }) {
  const { db } = deps;
  return {
    async get(userId: number, id: number) {
      const conv = await repo.findOwned(db, id, userId);
      if (!conv) throw new NotFoundError('hội thoại', id);
      const messages = await repo.messages(db, conv.id);
      return {
        id: conv.id,
        scope: (conv.scope ?? {}) as Record<string, unknown>,
        createdAt: toIso(conv.createdAt),
        messages: messages.map((m) => ({
          id: m.id,
          question: m.question,
          intent: m.intent,
          answer: m.answer,
          notFound: m.notFound,
          citations: (m.citations ?? []) as unknown[],
          confidence: toNumber(m.confidence),
          rating: m.rating as 1 | -1 | null,
          ratingComment: m.ratingComment,
          createdAt: toIso(m.createdAt),
        })),
      };
    },

    /** Chấm lại thì ghi đè lần chấm trước. Góp ý rỗng lưu null. */
    rate: (userId: number, messageId: number, body: { rating: 1 | -1; comment?: string | null }) =>
      deps.runInTx(userId, async (trx) => {
        const msg = await repo.findOwnedMessage(trx, messageId, userId);
        if (!msg) throw new NotFoundError('câu trả lời', messageId);
        await repo.setRating(trx, messageId, body.rating, body.comment?.trim() || null);
      }),
  };
}

export type ConversationService = ReturnType<typeof createConversationService>;
