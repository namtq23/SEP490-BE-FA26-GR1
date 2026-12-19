import type { AiClient, ChatRequest } from '../ai-client.js';
import { hashEmbedding, minimalValue, schemaDefs } from './fake-json.js';
import { fakeItinerary } from './fake-plan.js';
import {
  askAnswerReply,
  askRewriteReply,
  guessLanguage,
  opinionsReply,
  reasonsReply,
  tagsReply,
} from './fake-replies.js';

type Json = Record<string, unknown>;

/** Bóc lịch tối thiểu từ văn bản yêu cầu: tỉnh/thành có trong danh mục, số ngày, số khách. */
function parseReply(req: ChatRequest) {
  const base = minimalValue(req.jsonSchema, schemaDefs(req.jsonSchema)) as Json;
  const text = req.user.match(/<<<\n([\s\S]*)\n>>>/)?.[1] ?? req.user;
  const lower = text.toLowerCase();
  const destSchema = (req.jsonSchema.properties as Json | undefined)?.destinations as Json | undefined;
  const province = ((destSchema?.items as Json | undefined)?.properties as Json | undefined)?.province as
    Json | undefined;
  const names = ((province?.anyOf as Json[] | undefined) ?? [province ?? {}]).flatMap(
    (v) => (v.enum as unknown[] | undefined) ?? [],
  );
  const found = names
    .filter((n): n is string => typeof n === 'string' && lower.includes(n.toLowerCase()))
    .sort((a, b) => lower.indexOf(a.toLowerCase()) - lower.indexOf(b.toLowerCase()));
  const days = Number(lower.match(/(\d+)\s*(ngày|days?|天)/)?.[1]) || null;
  const adults = Number(lower.match(/(\d+)\s*(khách|pax|người|guests?|人|位)/)?.[1]) || null;
  return {
    ...base,
    language: guessLanguage(text),
    destinations: found.map((n) => ({ mention: n, province: n, evidence: n })),
    durationDays: days,
    nights: days ? days - 1 : null,
    guests: { ...(base.guests as Json), adults, evidence: adults ? String(adults) : null },
  };
}

const REPLIES: Record<string, (req: ChatRequest) => unknown> = {
  ItineraryPlan: (req) => fakeItinerary(req.user),
  // Nháp lịch trình gửi mỗi ngày một ô day1…dayN (drafts-generate.planDaySlotsSchema).
  ItineraryPlanDays: (req) => {
    const plan = fakeItinerary(req.user);
    return { ...plan, days: Object.fromEntries(plan.days.map((day, i) => [`day${i + 1}`, day])) };
  },
  FeedbackOpinionExtraction: (req) => opinionsReply(req.user),
  ServiceTags: (req) => tagsReply(req.user),
  TourSuggestionReasons: (req) => reasonsReply(req.user),
  AskRewrite: (req) => askRewriteReply(req.user),
  AskAnswer: (req) => askAnswerReply(req.user),
  TourRequestExtraction: parseReply,
  PageMarkdown: () => ({ markdown: '[AI giả lập] Không đọc ảnh khi chạy AI giả lập.' }),
};

/**
 * Client AI giả cho môi trường local (`AI_FAKE=true`): không gọi mạng, không tốn tiền.
 * Trả JSON đúng schema theo heuristic; schema lạ thì trả giá trị tối thiểu đúng JSON Schema.
 */
export function createLocalFakeAiClient(): AiClient {
  return {
    async chat(req) {
      const build = REPLIES[req.schemaName];
      let value: unknown;
      try {
        value = build ? build(req) : minimalValue(req.jsonSchema, schemaDefs(req.jsonSchema));
      } catch {
        value = minimalValue(req.jsonSchema, schemaDefs(req.jsonSchema));
      }
      const content = JSON.stringify(value);
      return {
        content,
        refusal: null,
        inputTokens: Math.ceil((req.system.length + req.user.length) / 4),
        outputTokens: Math.ceil(content.length / 4),
      };
    },
    async embed(_model, inputs) {
      return { vectors: inputs.map(hashEmbedding), tokens: Math.ceil(inputs.join(' ').length / 4) };
    },
  };
}
