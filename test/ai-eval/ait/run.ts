/* eslint-disable no-console -- manual evaluation CLI */
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Kysely } from 'kysely';
import type { DB } from '../../../src/db/database.js';
import { loadEnv } from '../../../src/config/env.js';
import { createAiCore } from '../../../src/modules/ai/ai-core.js';
import {
  AitOpinionCaseSchema,
  evaluateAitOpinion,
  summarizeAitOpinions,
} from '../../../src/modules/ai/eval/ait-eval.js';

export async function runAitEvaluation(db: Kysely<DB>, args: string[]) {
  const opt = (name: string) => args.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3);
  const directory = 'test/ai-eval/ait/opinions';
  const files = opt('file')
    ? [opt('file')!]
    : readdirSync(directory)
        .filter((f) => f.endsWith('.json'))
        .map((f) => join(directory, f));
  const cases = files.flatMap((f) => AitOpinionCaseSchema.array().parse(JSON.parse(readFileSync(f, 'utf8'))));
  if (!cases.length)
    throw new Error('Chưa có ca đánh giá AIT; bổ sung dữ liệu có đáp án trước khi gọi model.');
  const core = createAiCore({ db, env: loadEnv() });
  const rows = [];
  for (const c of cases) rows.push(await evaluateAitOpinion(core, c));
  const summary = summarizeAitOpinions(rows);
  const report = { runAt: new Date().toISOString(), summary, rows };
  if (opt('out')) writeFileSync(opt('out')!, JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report, null, 2));
  if (!args.includes('--no-fail') && (!summary.qualityPassed || !summary.corpusReady)) process.exitCode = 1;
}
