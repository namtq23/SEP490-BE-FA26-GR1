import type { AiClient, ChatRequest, ChatResult } from '../../src/modules/ai/ai-client.js';
import { EMBEDDING_DIMENSIONS } from '../../src/modules/ai/ai-client.js';

type ChatReply = Partial<ChatResult> | ((req: ChatRequest) => Partial<ChatResult>);

/**
 * Client AI giả cho unit/E2E — không gọi OpenAI.
 *  - chat: trả lần lượt các câu trả lời đã xếp hàng (`queueChat`), hoặc `defaultChat` theo schemaName.
 *  - embed: vector xác định từ nội dung (túi từ băm vào 1536 chiều) → văn bản giống nhau cho cosine cao.
 */
export function createFakeAiClient() {
  const chatCalls: ChatRequest[] = [];
  const embedCalls: string[][] = [];
  const queue: ChatReply[] = [];
  const defaults = new Map<string, ChatReply>();

  const client: AiClient = {
    async chat(req) {
      chatCalls.push(req);
      const reply = queue.shift() ?? defaults.get(req.schemaName);
      if (!reply) throw new Error(`fake AI: không có câu trả lời cho ${req.schemaName}`);
      const r = typeof reply === 'function' ? reply(req) : reply;
      return { content: null, refusal: null, inputTokens: 100, outputTokens: 50, ...r };
    },
    async embed(_model, inputs) {
      embedCalls.push(inputs);
      return { vectors: inputs.map(fakeEmbedding), tokens: Math.ceil(inputs.join(' ').length / 4) };
    },
  };

  return {
    client,
    chatCalls,
    embedCalls,
    queueChat(reply: ChatReply) {
      queue.push(reply);
    },
    /** Câu trả lời mặc định cho một schema (dùng khi hàng đợi rỗng). */
    defaultChat(schemaName: string, reply: ChatReply) {
      defaults.set(schemaName, reply);
    },
    json(value: unknown): Partial<ChatResult> {
      return { content: JSON.stringify(value) };
    },
  };
}

export function fakeEmbedding(text: string): number[] {
  const v = new Array<number>(EMBEDDING_DIMENSIONS).fill(0);
  const words = text
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean);
  for (const w of words) {
    let h = 2166136261;
    for (let i = 0; i < w.length; i++) h = Math.imul(h ^ w.charCodeAt(i), 16777619);
    v[Math.abs(h) % EMBEDDING_DIMENSIONS]! += 1;
  }
  const norm = Math.hypot(...v) || 1;
  return v.map((x) => x / norm);
}
