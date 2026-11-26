import type { Executor } from '../../db/database.js';
import { BusinessRuleError } from '../../shared/errors/index.js';
import { aiIndexJobRepository } from './ai-index-job.repository.js';
import type { KnowledgeSources, KnowledgeSourceType } from './knowledge.types.js';

/** Nhúng lại toàn bộ các loại nguồn: tạo việc UPSERT cho mọi nguồn đủ điều kiện; worker xử lý dần. */
export async function queueReindex(
  db: Executor,
  sources: KnowledgeSources,
  sourceTypes: KnowledgeSourceType[],
): Promise<{ queued: number }> {
  const missing = sourceTypes.filter((t) => !sources[t]);
  if (missing.length) throw new BusinessRuleError(`Chưa hỗ trợ nhúng nguồn: ${missing.join(', ')}`);
  let queued = 0;
  for (const type of new Set(sourceTypes)) {
    const ids = await sources[type]!.listIds(db);
    queued += await aiIndexJobRepository.enqueueMany(db, type, ids);
  }
  return { queued };
}
