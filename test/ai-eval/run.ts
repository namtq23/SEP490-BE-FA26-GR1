/* eslint-disable no-console -- lệnh dòng lệnh, in kết quả ra terminal */
// Bộ đánh giá offline AI — gọi model THẬT (tốn token), chỉ chạy tay, không chạy trong CI.
//
//   npm run ai:eval -- qa [--file=đường/dẫn.json] [--user=SALE-01] [--limit=N] [--out=report.json] [--no-fail]
//       Chạy các câu trong test/ai-eval/qa/cases/*.json qua đúng luồng POST /ai/ask (DB + kho tri thức hiện tại),
//       chấm và in chỉ số so với mục tiêu spec BE-AQA §8. Không lưu hội thoại (mỗi câu chạy trong transaction rollback).
//       Thoát mã 1 khi chưa đạt mục tiêu (trừ khi --no-fail).
//
//   npm run ai:eval -- qa:export-rated [--rating=-1] [--since=YYYY-MM-DD] [--out=test/ai-eval/qa/from-feedback.json]
//       Xuất câu bị chấm 👎 thành bản nháp câu đánh giá để nhóm điền đáp án (spec BE-AQA §8).
//
// Cần: DATABASE_URL, AI_ENABLED=true, OPENAI_API_KEY, OPENAI_CHAT_MODEL (đọc từ .env như API).
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { runAitEvaluation } from './ait/run.js';
import { loadEnv } from '../../src/config/env.js';
import { createDatabase, type DB } from '../../src/db/database.js';
import type { TxRunner } from '../../src/db/transaction.js';
import { Permission } from '../../src/shared/permissions.js';
import { authRepository } from '../../src/modules/auth/auth.repository.js';
import { createAiCore } from '../../src/modules/ai/ai-core.js';
import { aiConversationRepository } from '../../src/modules/ai/ai-conversation.repository.js';
import { createAskService } from '../../src/modules/ai/ask/ask.service.js';
import { createKnowledgeService } from '../../src/modules/ai/knowledge.service.js';
import {
  formatSummary,
  QaCaseFileSchema,
  scoreCase,
  summarize,
  type CaseResult,
  type QaCase,
} from '../../src/modules/ai/eval/qa-eval.js';
import { draftCasesFromRated } from '../../src/modules/ai/eval/qa-feedback-cases.js';
import type { Kysely } from 'kysely';

const CASES_DIR = 'test/ai-eval/qa/cases';
const args = process.argv.slice(2);
const suite = args.find((a) => a.startsWith('--suite='))?.slice(8) ?? args.find((a) => !a.startsWith('--'));
const opt = (name: string) => args.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3);
const flag = (name: string) => args.includes(`--${name}`);

function loadCases(): QaCase[] {
  const file = opt('file');
  const files = file
    ? [file]
    : existsSync(CASES_DIR)
      ? readdirSync(CASES_DIR)
          .filter((f) => f.endsWith('.json'))
          .sort()
          .map((f) => join(CASES_DIR, f))
      : [];
  const cases = files.flatMap((f) => {
    const parsed = QaCaseFileSchema.safeParse(JSON.parse(readFileSync(f, 'utf8')));
    if (!parsed.success)
      throw new Error(`${f}: ${parsed.error.issues[0]?.path.join('.')} ${parsed.error.issues[0]?.message}`);
    return parsed.data;
  });
  const ids = new Set<string>();
  for (const c of cases) {
    if (ids.has(c.id)) throw new Error(`Trùng id câu đánh giá: ${c.id}`);
    ids.add(c.id);
  }
  const limit = Number(opt('limit') ?? 0);
  return limit > 0 ? cases.slice(0, limit) : cases;
}

/** Mỗi câu chạy trong một transaction rồi rollback: đánh giá không để lại hội thoại trong DB. */
function rollbackRunner(db: Kysely<DB>): TxRunner {
  const ROLLBACK = Symbol('rollback');
  return async (_userId, fn) => {
    let result: Awaited<ReturnType<typeof fn>> | undefined;
    try {
      await db.transaction().execute(async (trx) => {
        result = await fn(trx);
        throw ROLLBACK;
      });
    } catch (err) {
      if (err !== ROLLBACK) throw err;
    }
    return result as Awaited<ReturnType<typeof fn>>;
  };
}

async function runQa(db: Kysely<DB>) {
  const env = loadEnv();
  if (!env.AI_ENABLED)
    throw new Error('Cần AI_ENABLED=true, OPENAI_API_KEY, OPENAI_CHAT_MODEL trong .env để chạy đánh giá.');
  const cases = loadCases();
  if (!cases.length)
    throw new Error(
      `Chưa có câu đánh giá trong ${CASES_DIR}/*.json. Xem định dạng ở test/ai-eval/qa/README.md và ví dụ examples.json.`,
    );
  const core = createAiCore({ db, env });
  const ask = createAskService({
    db,
    runInTx: rollbackRunner(db),
    core,
    knowledge: createKnowledgeService({ db, core }),
  });
  const askers = new Map<string, { id: number; canSeeFeedback: boolean }>();
  const askerOf = async (code: string) => {
    const hit = askers.get(code);
    if (hit) return hit;
    const user = await authRepository.findByLogin(db, code);
    if (!user) throw new Error(`Không có người dùng ${code}`);
    const perms = await authRepository.listPermissionCodes(db, user.id);
    const asker = {
      id: user.id,
      canSeeFeedback: perms.includes(Permission.QuotationView) || perms.includes(Permission.QuotationManage),
    };
    askers.set(code, asker);
    return asker;
  };

  const results: CaseResult[] = [];
  for (const [i, c] of cases.entries()) {
    const started = Date.now();
    try {
      const res = await ask.ask(await askerOf(c.user ?? opt('user') ?? 'SALE-01'), {
        question: c.question,
        scope: c.scope ?? null,
      });
      const r = scoreCase(c, res, Date.now() - started);
      results.push(r);
      const ok = r.answerCorrect && r.citationCorrect !== false;
      console.log(
        `${ok ? '✓' : '✗'} [${i + 1}/${cases.length}] ${c.id}${r.missing.length ? ` — thiếu: ${r.missing.join(', ')}` : ''}`,
      );
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      results.push(scoreCase(c, null, Date.now() - started, message));
      console.log(`! [${i + 1}/${cases.length}] ${c.id} — lỗi: ${message}`);
    }
  }
  const summary = summarize(results);
  console.log(`\n${formatSummary(summary)}`);
  const out = opt('out');
  if (out) {
    writeFileSync(
      out,
      JSON.stringify(
        { runAt: new Date().toISOString(), model: env.OPENAI_CHAT_MODEL, summary, results },
        null,
        2,
      ),
    );
    console.log(`Đã ghi báo cáo: ${out}`);
  }
  if (!summary.passed && !flag('no-fail')) process.exitCode = 1;
}

async function exportRated(db: Kysely<DB>) {
  const rating = Number(opt('rating') ?? -1) === 1 ? 1 : -1;
  const since = opt('since');
  const rows = await aiConversationRepository.ratedMessages(db, {
    rating,
    ...(since ? { since: new Date(since) } : {}),
  });
  const drafts = draftCasesFromRated(rows);
  const out = opt('out') ?? 'test/ai-eval/qa/from-feedback.json';
  writeFileSync(out, `${JSON.stringify(drafts, null, 2)}\n`);
  console.log(
    `Đã xuất ${drafts.length} câu ${rating === -1 ? '👎' : '👍'} ra ${out}. Điền expect rồi chuyển vào ${CASES_DIR}/.`,
  );
}

const env = loadEnv();
const database = createDatabase({ connectionString: env.DATABASE_URL, max: 2 });
try {
  if (suite === 'ait') await runAitEvaluation(database.db, args);
  else if (suite === 'qa') await runQa(database.db);
  else if (suite === 'qa:export-rated') await exportRated(database.db);
  else {
    console.error(
      suite === 'air'
        ? 'Bộ đánh giá trợ lý tạo chuyến (BE-AIR-09) chưa làm.'
        : 'Dùng: npm run ai:eval -- qa | qa:export-rated  (xem đầu file test/ai-eval/run.ts)',
    );
    process.exitCode = 1;
  }
} catch (err) {
  console.error(err instanceof Error ? err.message : err);
  process.exitCode = 1;
} finally {
  await database.close();
}
