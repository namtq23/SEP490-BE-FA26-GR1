/* eslint-disable no-console -- CLI output */
import { loadEnv } from '../../../config/env.js';
import { createDatabase } from '../../../db/database.js';
import { opinionsRepository } from '../ait/opinions.repository.js';

const args = process.argv.slice(2);
const since = args.find((a) => a.startsWith('--since='))?.slice(8);
if (!args.includes('--all') && !since) throw new Error('Dùng --all hoặc --since=YYYY-MM-DD');
if (since && !/^\d{4}-\d{2}-\d{2}$/.test(since)) throw new Error('Ngày không hợp lệ');
const env = loadEnv();
if (!env.AIT_ENABLED || !env.AI_ENABLED) throw new Error('Chưa bật AI_ENABLED và AIT_ENABLED');
const database = createDatabase({ connectionString: env.DATABASE_URL, max: 2 });
try {
  const ids = await opinionsRepository.reextractIds(database.db, {
    all: args.includes('--all'),
    ...(since ? { since } : {}),
  });
  // System CLI queues in a transaction with audit actor NULL.
  await database.db.transaction().execute(async (trx) => {
    for (const id of ids) await opinionsRepository.queue(trx, 'FEEDBACK_OPINION', id);
  });
  console.log(`Đã tạo ${ids.length} việc tách ý kiến; worker API sẽ xử lý.`);
} finally {
  await database.close();
}
