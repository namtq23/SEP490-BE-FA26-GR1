/* eslint-disable no-console -- lệnh dòng lệnh, in kết quả ra terminal */
// npm run ai:reindex -- --source=TOUR_TEMPLATE[,QUOTATION_PROGRAM]
// Tạo việc nhúng cho mọi nguồn đủ điều kiện; worker trong API (AI_ENABLED=true) xử lý dần.
import { loadEnv } from '../../../config/env.js';
import { createDatabase } from '../../../db/database.js';
import { knowledgeSources } from '../knowledge-sources.js';
import { KNOWLEDGE_SOURCE_TYPES, type KnowledgeSourceType } from '../knowledge.types.js';
import { queueReindex } from '../reindex.service.js';

const arg = process.argv.find((a) => a.startsWith('--source='))?.slice('--source='.length);
const types = (arg ? arg.split(',') : Object.keys(knowledgeSources)).map((t) => t.trim()).filter(Boolean);
const invalid = types.filter((t) => !(KNOWLEDGE_SOURCE_TYPES as readonly string[]).includes(t));
if (!types.length || invalid.length) {
  console.error(
    `Loại nguồn không hợp lệ: ${invalid.join(', ') || '(trống)'}. Hợp lệ: ${KNOWLEDGE_SOURCE_TYPES.join(', ')}`,
  );
  process.exit(1);
}

const env = loadEnv();
const database = createDatabase({ connectionString: env.DATABASE_URL, max: 2 });
try {
  const r = await database.db
    .transaction()
    .execute((trx) => queueReindex(trx, knowledgeSources, types as KnowledgeSourceType[]));
  console.log(`Đã tạo ${r.queued} việc nhúng cho ${types.join(', ')}.`);
} catch (err) {
  console.error(err instanceof Error ? err.message : err);
  process.exitCode = 1;
} finally {
  await database.close();
}
