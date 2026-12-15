/* eslint-disable no-console -- script dòng lệnh, in tiến trình ra terminal */
/*
 * Nhúng ngay toàn bộ việc trong hàng đợi ai_index_job (worker API chỉ làm 20 việc/10 giây).
 *   DATABASE_URL=... AI_ENABLED=true AI_FAKE=true npx tsx db/demoset/index-now.ts
 * Dùng cùng cấu hình AI với API (AI_FAKE=true → vectơ giả, không tốn tiền; tắt AI_FAKE + có OPENAI_API_KEY → nhúng thật).
 */
import { loadEnv } from '../../src/config/env.js';
import { createDatabase } from '../../src/db/database.js';
import { createLogger } from '../../src/shared/logger.js';
import { createAiCore } from '../../src/modules/ai/ai-core.js';
import { createIndexer } from '../../src/modules/ai/indexer.js';
import { knowledgeSources } from '../../src/modules/ai/knowledge-sources.js';
import { createSupplierSources } from '../../src/modules/ai/sources/supplier-sources.js';

const env = loadEnv();
const logger = createLogger({ ...env, LOG_LEVEL: 'warn' });
const database = createDatabase({ connectionString: env.DATABASE_URL, max: 4 });
const core = createAiCore({ db: database.db, env, logger });
const indexer = createIndexer({ db: database.db, core, sources: { ...knowledgeSources, ...createSupplierSources({}) } });
let total = 0;
try {
  for (;;) {
    const r = await indexer.runBatch(200);
    if (!r.claimed) break;
    total += r.claimed;
    process.stdout.write(`\r[demoset] đã nhúng ${total} việc`);
  }
} finally {
  await database.close();
}
console.log(`\n[demoset] Hàng đợi nhúng đã xong (${total} việc).`);
