import { sql } from 'kysely';
import type { Executor } from '../../db/database.js';
import type { AiFeature } from './ai-client.js';

export type AiCallStatus = 'OK' | 'ERROR' | 'REFUSED' | 'BUDGET';

export interface AiCallLogInput {
  userId: number | null;
  feature: AiFeature;
  model: string;
  inputTokens?: number | null;
  outputTokens?: number | null;
  latencyMs?: number | null;
  status: AiCallStatus;
  /** Chỉ mô tả lỗi kỹ thuật — không bao giờ chứa văn bản nguồn chưa che. */
  error?: string | null;
  requestRef?: string | null;
}

/**
 * ai_call_log: nhật ký máy sinh, không có audit_change và phải được ghi kể cả khi nghiệp vụ lỗi
 * → ghi thẳng bằng executor truyền vào (không gói trong transaction của nghiệp vụ).
 */
export const aiLogRepository = {
  async insert(db: Executor, row: AiCallLogInput) {
    await db
      .insertInto('aiCallLog')
      .values({
        userId: row.userId,
        feature: row.feature,
        model: row.model.slice(0, 60),
        inputTokens: row.inputTokens ?? null,
        outputTokens: row.outputTokens ?? null,
        latencyMs: row.latencyMs ?? null,
        status: row.status,
        error: row.error ? row.error.slice(0, 2000) : null,
        requestRef: row.requestRef ? row.requestRef.slice(0, 60) : null,
      })
      .execute();
  },

  /** Tổng token (vào + ra) đã dùng từ 0 giờ hôm nay theo giờ DB. */
  async tokensUsedToday(db: Executor): Promise<number> {
    const row = await db
      .selectFrom('aiCallLog')
      .select(
        sql<string>`COALESCE(SUM(COALESCE(input_tokens, 0) + COALESCE(output_tokens, 0)), 0)`.as('used'),
      )
      .where('createdAt', '>=', sql<Date>`date_trunc('day', now())`)
      .executeTakeFirst();
    return Number(row?.used ?? 0);
  },
};

export type AiLogRepository = typeof aiLogRepository;
