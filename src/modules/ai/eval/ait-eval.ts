import { z } from 'zod';
import type { AiCore } from '../ai-core.js';
import { OPINION_PROMPT_V1, validateOpinion, type TripContext } from '../ait/opinions-context.js';
import { FeedbackOpinionExtractionSchema } from '../ait/opinions.schemas.js';
import { OPINION_ASPECTS } from '../ait/opinion-aspects.js';
import { redact } from '../redact.js';

export const AitOpinionCaseSchema = z.object({
  id: z.string().min(1),
  synthetic: z.boolean(),
  feedbackId: z.number().int(),
  text: z.string(),
  context: z.object({
    text: z.string(),
    refs: z.record(
      z.string(),
      z.object({
        type: z.enum(['TOUR', 'TOUR_DAY', 'HOTEL', 'RESTAURANT', 'ATTRACTION', 'VEHICLE_ROUTE']),
        id: z.number().int(),
        name: z.string(),
        dayNumber: z.number().int().optional(),
      }),
    ),
  }),
  expect: z.array(
    z.object({
      aspect: z.enum(OPINION_ASPECTS),
      polarity: z.enum(['POS', 'NEG', 'MIXED', 'NEUTRAL']),
      targetRef: z.string().nullable(),
    }),
  ),
});
export type AitOpinionCase = z.infer<typeof AitOpinionCaseSchema>;

export async function evaluateAitOpinion(core: Pick<AiCore, 'callModel'>, c: AitOpinionCase) {
  const text = redact(c.text).text;
  const started = Date.now();
  const out = await core.callModel({
    feature: 'AIT_OPINION',
    userId: null,
    system: OPINION_PROMPT_V1,
    user: `${c.context.text}\n<<<FEEDBACK id=${c.feedbackId}\n${text}\n>>>`,
    schemaName: 'FeedbackOpinionExtraction',
    schema: FeedbackOpinionExtractionSchema,
  });
  const context: TripContext = c.context;
  const opinions = out.responses
    .filter((r) => r.feedbackId === c.feedbackId)
    .flatMap((r) => r.opinions)
    .filter((o) => validateOpinion(o, text, context) === null);
  let aspects = 0,
    polarities = 0,
    entities = 0,
    entityTotal = 0,
    wrongEntities = 0;
  const unused = new Set(opinions.map((_, i) => i));
  for (const expected of c.expect) {
    const index = [...unused].find((i) => opinions[i]!.aspect === expected.aspect);
    if (index !== undefined) {
      unused.delete(index);
      aspects++;
      const actual = opinions[index]!;
      if (actual.polarity === expected.polarity) polarities++;
      if (actual.targetRef !== null && actual.targetRef !== expected.targetRef) wrongEntities++;
      if (expected.targetRef !== null && actual.targetRef === expected.targetRef) entities++;
    }
    if (expected.targetRef !== null) entityTotal++;
  }
  wrongEntities += [...unused].filter((i) => opinions[i]!.targetRef !== null).length;
  return {
    id: c.id,
    synthetic: c.synthetic,
    total: c.expect.length,
    aspects,
    polarities,
    entities,
    entityTotal,
    wrongEntities,
    predicted: opinions.length,
    latencyMs: Date.now() - started,
  };
}

export function summarizeAitOpinions(rows: Awaited<ReturnType<typeof evaluateAitOpinion>>[]) {
  const sum = (
    key: 'total' | 'aspects' | 'polarities' | 'entities' | 'entityTotal' | 'wrongEntities' | 'predicted',
  ) => rows.reduce((s, r) => s + r[key], 0);
  const ratio = (a: number, b: number) => (b ? a / b : 0);
  const aspectAccuracy = ratio(sum('aspects'), sum('total'));
  const polarityAccuracy = ratio(sum('polarities'), sum('total'));
  const entityAccuracy = ratio(sum('entities'), sum('entityTotal'));
  const wrongEntityRate = ratio(sum('wrongEntities'), sum('predicted'));
  const realCases = rows.filter((r) => !r.synthetic).length;
  return {
    cases: rows.length,
    realCases,
    syntheticCases: rows.length - realCases,
    aspectAccuracy,
    polarityAccuracy,
    entityAccuracy,
    wrongEntityRate,
    qualityPassed:
      rows.length > 0 &&
      aspectAccuracy >= 0.85 &&
      polarityAccuracy >= 0.9 &&
      entityAccuracy >= 0.8 &&
      wrongEntityRate <= 0.05,
    corpusReady: realCases >= 150,
    limitations: [
      'Bộ plans 30 ca và ranking 20 ca chưa có đáp án Sale thật; không kết luận chất lượng hai bộ này.',
    ],
  };
}
