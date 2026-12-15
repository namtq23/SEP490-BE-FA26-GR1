/*
 * DEMOSET — bộ dữ liệu demo lớn để chứng minh AI (gợi ý tour theo thị trường, rủi ro/đề xuất, nháp lịch trình, tách ý kiến).
 *
 *   DATABASE_URL=postgres://bbk:bbk_dev_password@localhost:5433/bbk_demoset npx tsx db/demoset/seed.ts
 *
 * XOÁ TOÀN BỘ dữ liệu nghiệp vụ của DB đích (giữ tài khoản, quyền, danh mục hệ thống). Chỉ chạy trên DB local/demo.
 * Kết quả phụ: db/demoset/out/ (đáp án ý kiến, sự thật cần chứng minh, mã tham chiếu, file CSV feedback).
 */
import { writeFileSync, mkdirSync, rmSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createDatabase } from '../../src/db/database.js';
import { createPreferencesService } from '../../src/modules/ai/ait/preferences.service.js';
import { RULES } from './data/history.js';
import { DB_URL, log, pool } from './lib.js';
import { loadCatalog, wipe } from './steps/catalog.js';
import { loadCurrent } from './steps/current.js';
import { loadHistory, type AnswerRow } from './steps/history.js';
import { loadTemplates } from './steps/tours.js';

const OUT = join(dirname(fileURLToPath(import.meta.url)), 'out');
const dbName = new URL(DB_URL).pathname.slice(1);
if (!/(_demo|_demoset|_test|bbk_travel)$/.test(dbName) || /prod/i.test(DB_URL)) throw new Error(`Từ chối chạy trên DB "${dbName}"`);
if (!process.argv.includes('--yes') && dbName === 'bbk_travel')
  throw new Error('DB bbk_travel là DB dev chính: thêm --yes nếu chắc chắn muốn xoá và nạp demoset.');

const t0 = Date.now();
rmSync(OUT, { recursive: true, force: true });
const p = pool();
const c = await p.connect();
const answers: AnswerRow[] = [];
const liveAnswers: AnswerRow[] = [];
let refs: Record<string, unknown> | undefined;
try {
  const width = (await c.query(`SELECT character_maximum_length AS n FROM information_schema.columns
    WHERE table_schema='bbk_travel' AND table_name='feedback_opinion' AND column_name='target_type'`)).rows[0]?.n;
  if (width !== null && width < 13) {
    if (process.argv.includes('--fix-schema')) {
      await c.query(readFileSync(join(dirname(fileURLToPath(import.meta.url)), 'fix-target-type.sql'), 'utf8'));
      log('Đã nới feedback_opinion.target_type lên VARCHAR(16) (bản vá tạm cho DB demo).');
    } else {
      log(`CẢNH BÁO: feedback_opinion.target_type đang là VARCHAR(${width}) → không lưu được ý kiến về tuyến xe và worker tách ý kiến sẽ lỗi khi nhập CSV. Chạy lại với --fix-schema để vá DB demo.`);
    }
  }
  await c.query('BEGIN');
  await c.query(`SET LOCAL search_path = bbk_travel, public`);
  await wipe(c);
  const cat = await loadCatalog(c);
  const templates = await loadTemplates(c, cat);
  log(`Tour mẫu: ${Object.keys(templates).length}.`);
  await loadHistory(c, cat, templates, answers);
  const current = await loadCurrent(c, cat, templates, join(OUT, 'feedback-csv'), liveAnswers);
  await c.query('COMMIT');
  refs = {
    templates: Object.fromEntries(Object.entries(templates).map(([k, t]) => [k, { id: t.id, code: t.code, name: t.def.name }])),
    markets: cat.markets,
    entities: {
      hotels: Object.fromEntries(Object.entries(cat.hotels).map(([k, v]) => [k, { id: v.id, name: v.names.vi }])),
      restaurants: Object.fromEntries(Object.entries(cat.restaurants).map(([k, v]) => [k, { id: v.id, name: v.names.vi }])),
      attractions: Object.fromEntries(Object.entries(cat.attractions).map(([k, v]) => [k, { id: v.id, name: v.names.vi }])),
      routes: Object.fromEntries(Object.entries(cat.routes).map(([k, v]) => [k, { id: v.id, name: v.names.vi }])),
    },
    requests: current.reqIds,
    liveGroups: current.live,
  };
} catch (e) {
  await c.query('ROLLBACK');
  throw e;
} finally {
  c.release();
  await p.end();
}

/* Tính lại điểm sở thích thị trường ngay (không đợi worker 02:00). */
const database = createDatabase({ connectionString: DB_URL, max: 2 });
try {
  await createPreferencesService({ db: database.db, runInTx: (_a, fn) => database.db.transaction().execute(fn) }).recompute(0);
} finally {
  await database.close();
}

mkdirSync(OUT, { recursive: true });
writeFileSync(join(OUT, 'answer-key.json'), JSON.stringify({ version: 'DEMOSET_GOLD_V1', note: 'Ý kiến đúng của từng phản hồi lịch sử (khớp theo response_hash).', rows: answers }, null, 1));
writeFileSync(join(OUT, 'answer-key-csv.json'), JSON.stringify({ note: 'Ý kiến đúng của các file CSV chờ nhập (khớp theo quotationNumber + respondent).', rows: liveAnswers }, null, 1));
writeFileSync(join(OUT, 'truths.json'), JSON.stringify(RULES.map((r) => ({ id: r.id, truth: r.truth, markets: r.markets, targets: r.targets, aspect: r.aspect, expectedSign: r.pol })), null, 1));
writeFileSync(join(OUT, 'refs.json'), JSON.stringify(refs, null, 1));
log(`Xong sau ${Math.round((Date.now() - t0) / 1000)} giây. Kết quả phụ: ${OUT}`);
