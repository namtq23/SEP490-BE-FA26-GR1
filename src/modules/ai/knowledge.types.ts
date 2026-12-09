import type { Executor } from '../../db/database.js';

export const KNOWLEDGE_SOURCE_TYPES = [
  'TOUR_TEMPLATE',
  'QUOTATION_PROGRAM',
  'CONTRACT_DOC',
  'ADDENDUM_DOC',
  'PRICE_SHEET_DOC',
  'SERVICE_CONDITION',
  'SURVEY_NOTE',
  'FEEDBACK_COMMENT',
  'VISA_NOTE',
  'TOUR_DAY',
] as const;

export type KnowledgeSourceType = (typeof KNOWLEDGE_SOURCE_TYPES)[number];

/** Văn bản dựng từ một nguồn để nhúng. Mỗi phần (vd một trang PDF) được chia đoạn riêng. */
export interface SourceDoc {
  title: string;
  metadata: Record<string, unknown>;
  sections: { text: string; metadata?: Record<string, unknown> }[];
}

/** Cách dựng tài liệu cho một loại nguồn (BE-AIR §6.2, BE-AQA §6.1). */
export interface KnowledgeSource {
  /** null → nguồn không còn (hoặc không còn đủ điều kiện tìm kiếm) → xoá đoạn. */
  build(db: Executor, sourceId: number): Promise<SourceDoc | null>;
  /** Mọi id nguồn đủ điều kiện — dùng cho nhúng lại toàn bộ. */
  listIds(db: Executor): Promise<number[]>;
}

export type KnowledgeSources = Partial<Record<KnowledgeSourceType, KnowledgeSource>>;
