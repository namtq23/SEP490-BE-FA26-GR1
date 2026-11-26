import type { Executor } from '../../db/database.js';
import type { AiCore } from './ai-core.js';
import { knowledgeRepository, type ChunkFilter, type ChunkHit } from './knowledge.repository.js';
import { rrf } from './rrf.js';

/** Mỗi danh sách lấy 30, gộp RRF lấy k (mặc định 8) — spec BE-AIR §5.4. */
export const SEARCH_POOL = 30;
export const DEFAULT_K = 8;

export interface SearchInput extends ChunkFilter {
  query: string;
  k?: number;
  userId?: number | null;
  requestRef?: string;
}

export interface SearchHit extends Omit<ChunkHit, 'score'> {
  /** Điểm RRF sau khi gộp. */
  score: number;
  /** Độ giống cosine với câu truy vấn (null nếu đoạn chỉ có trong danh sách từ khoá). */
  cosine: number | null;
}

/**
 * Tìm lai: lọc nguồn/metadata bằng SQL trước, rồi top 30 theo vector + top 30 theo full-text,
 * gộp bằng RRF (k = 60) → top k.
 */
export function createKnowledgeService(deps: {
  db: Executor;
  core: Pick<AiCore, 'embed'>;
  repo?: typeof knowledgeRepository;
}) {
  const repo = deps.repo ?? knowledgeRepository;
  return {
    async search(input: SearchInput): Promise<SearchHit[]> {
      const filter: ChunkFilter = {
        sourceTypes: input.sourceTypes,
        sourceIds: input.sourceIds,
        metadata: input.metadata,
        anyMetadata: input.anyMetadata,
        excludeMetadata: input.excludeMetadata,
        validOn: input.validOn,
        serviceCategories: input.serviceCategories,
      };
      const [embedding] = await deps.core.embed([input.query], {
        userId: input.userId ?? null,
        requestRef: input.requestRef,
      });
      const [byVector, byText] = await Promise.all([
        repo.vectorTop(deps.db, filter, embedding!, SEARCH_POOL),
        repo.textTop(deps.db, filter, input.query, SEARCH_POOL),
      ]);
      const cosine = new Map(byVector.map((h) => [h.id, Number(h.score)]));
      return rrf([byVector, byText])
        .slice(0, input.k ?? DEFAULT_K)
        .map(({ item, score }) => ({ ...item, score, cosine: cosine.get(item.id) ?? null }));
    },
  };
}

export type KnowledgeService = ReturnType<typeof createKnowledgeService>;
