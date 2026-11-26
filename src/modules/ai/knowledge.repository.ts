import { sql, type SelectQueryBuilder } from 'kysely';
import type { DB, Executor } from '../../db/database.js';
import type { KnowledgeSourceType } from './knowledge.types.js';

export interface ChunkFilter {
  sourceTypes: KnowledgeSourceType[];
  /** Chỉ tìm trong các nguồn này (vd các tour ứng viên). */
  sourceIds?: number[];
  /** Lọc metadata dạng chứa (`metadata @> {...}`). */
  metadata?: Record<string, unknown>;
  /** Khớp ít nhất một mẫu chứa (vd đoạn của một trong các NCC của báo giá). Mảng rỗng → không khớp gì. */
  anyMetadata?: Record<string, unknown>[];
  /** Bỏ đoạn có metadata chứa mẫu này (vd `{ expired: true }`). */
  excludeMetadata?: Record<string, unknown>;
  /** Chỉ đoạn còn hiệu lực ở ngày này (`validFrom`/`validTo` trong metadata; nguồn không có hiệu lực vẫn giữ). */
  validOn?: string;
  /** Loại dịch vụ người hỏi được xem; null = mọi loại. Đoạn không gắn loại dịch vụ (phản hồi khách) vẫn giữ. */
  serviceCategories?: string[] | null;
}

export interface ChunkHit {
  id: number;
  sourceType: string;
  sourceId: number;
  chunkNo: number;
  title: string;
  content: string;
  metadata: unknown;
  score: number;
}

export interface ChunkRow {
  sourceType: KnowledgeSourceType;
  sourceId: number;
  chunkNo: number;
  title: string;
  content: string;
  contentHash: string;
  metadata: Record<string, unknown>;
  embedding: number[];
}

/** Vector → literal pgvector `[0.1,0.2,…]`. */
export const toVectorLiteral = (v: number[]) => `[${v.join(',')}]`;

type ChunkQuery = SelectQueryBuilder<DB, 'knowledgeChunk', object>;

function applyFilter<Q extends ChunkQuery>(q: Q, f: ChunkFilter): Q {
  let out = q.where('sourceType', 'in', f.sourceTypes) as Q;
  if (f.sourceIds) out = out.where('sourceId', 'in', f.sourceIds.length ? f.sourceIds : [-1]) as Q;
  if (f.metadata) out = out.where(sql<boolean>`metadata @> ${JSON.stringify(f.metadata)}::jsonb`) as Q;
  if (f.anyMetadata) {
    const any = f.anyMetadata.map((m) => sql<boolean>`metadata @> ${JSON.stringify(m)}::jsonb`);
    out = out.where(any.length ? sql<boolean>`(${sql.join(any, sql` OR `)})` : sql<boolean>`false`) as Q;
  }
  if (f.excludeMetadata)
    out = out.where(sql<boolean>`NOT (metadata @> ${JSON.stringify(f.excludeMetadata)}::jsonb)`) as Q;
  if (f.validOn)
    out = out.where(
      sql<boolean>`coalesce(metadata->>'validFrom', '0000-01-01') <= ${f.validOn}
        AND coalesce(metadata->>'validTo', '9999-12-31') >= ${f.validOn}`,
    ) as Q;
  if (f.serviceCategories) {
    const cats = f.serviceCategories.length ? f.serviceCategories : ['__none__'];
    out = out.where(
      sql<boolean>`(metadata->>'serviceCategory' IS NULL OR metadata->>'serviceCategory' IN (${sql.join(cats)}))`,
    ) as Q;
  }
  return out;
}

const hitColumns = ['id', 'sourceType', 'sourceId', 'chunkNo', 'title', 'content', 'metadata'] as const;

export const knowledgeRepository = {
  async existingHashes(db: Executor, sourceType: KnowledgeSourceType, sourceId: number) {
    return db
      .selectFrom('knowledgeChunk')
      .select(['chunkNo', 'contentHash'])
      .where('sourceType', '=', sourceType)
      .where('sourceId', '=', sourceId)
      .execute();
  },

  /** Ghi một đoạn (nội dung đổi thì thay cả vector). */
  async upsertChunk(db: Executor, row: ChunkRow) {
    const values = {
      sourceType: row.sourceType,
      sourceId: row.sourceId,
      chunkNo: row.chunkNo,
      title: row.title.slice(0, 300),
      content: row.content,
      contentHash: row.contentHash,
      metadata: JSON.stringify(row.metadata),
      embedding: toVectorLiteral(row.embedding),
    };
    await db
      .insertInto('knowledgeChunk')
      .values(values)
      .onConflict((oc) =>
        oc.columns(['sourceType', 'sourceId', 'chunkNo']).doUpdateSet({
          title: values.title,
          content: values.content,
          contentHash: values.contentHash,
          metadata: values.metadata,
          embedding: values.embedding,
          indexedAt: sql`CURRENT_TIMESTAMP`,
        }),
      )
      .execute();
  },

  /** Cập nhật metadata/tiêu đề cho đoạn không đổi nội dung (không cần nhúng lại). */
  async touchChunk(
    db: Executor,
    key: { sourceType: KnowledgeSourceType; sourceId: number; chunkNo: number },
    patch: { title: string; metadata: Record<string, unknown> },
  ) {
    await db
      .updateTable('knowledgeChunk')
      .set({ title: patch.title.slice(0, 300), metadata: JSON.stringify(patch.metadata) })
      .where('sourceType', '=', key.sourceType)
      .where('sourceId', '=', key.sourceId)
      .where('chunkNo', '=', key.chunkNo)
      .execute();
  },

  /** Xoá đoạn thừa (chunk_no ≥ fromChunkNo); fromChunkNo = 0 → xoá cả nguồn. */
  async removeChunks(db: Executor, sourceType: KnowledgeSourceType, sourceId: number, fromChunkNo = 0) {
    await db
      .deleteFrom('knowledgeChunk')
      .where('sourceType', '=', sourceType)
      .where('sourceId', '=', sourceId)
      .where('chunkNo', '>=', fromChunkNo)
      .execute();
  },

  /** Top n theo cosine; score = độ giống cosine (1 − khoảng cách). */
  async vectorTop(
    db: Executor,
    filter: ChunkFilter,
    embedding: number[],
    limit: number,
  ): Promise<ChunkHit[]> {
    const vec = toVectorLiteral(embedding);
    const distance = sql`embedding <=> ${vec}::public.vector`;
    const rows = await applyFilter(db.selectFrom('knowledgeChunk') as ChunkQuery, filter)
      .select([...hitColumns, sql<number>`1 - (${distance})`.as('score')])
      .orderBy(distance)
      .limit(limit)
      .execute();
    return rows as ChunkHit[];
  },

  /**
   * Top n theo full-text (bỏ dấu): bắt mã HĐ, tên riêng, con số mà vector hay bỏ sót.
   * Các từ của câu hỏi nối bằng OR để câu dài vẫn khớp; ts_rank xếp đoạn chứa nhiều từ lên trước.
   */
  async textTop(db: Executor, filter: ChunkFilter, query: string, limit: number): Promise<ChunkHit[]> {
    const tsq = sql`to_tsquery('simple', array_to_string(
      tsvector_to_array(to_tsvector('simple', bbk_travel.unaccent_immutable(${query}))), ' | '))`;
    const rows = await applyFilter(db.selectFrom('knowledgeChunk') as ChunkQuery, filter)
      .select([...hitColumns, sql<number>`ts_rank(tsv, ${tsq})`.as('score')])
      .where(sql<boolean>`tsv @@ ${tsq}`)
      .orderBy('score', 'desc')
      .limit(limit)
      .execute();
    return rows as ChunkHit[];
  },
};

export type KnowledgeRepository = typeof knowledgeRepository;
