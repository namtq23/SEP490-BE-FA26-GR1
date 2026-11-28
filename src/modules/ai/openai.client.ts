import OpenAI from 'openai';
import type { AiClient } from './ai-client.js';

/** Timeout 30 s, SDK tự thử lại 2 lần khi gặp 429/5xx/mất kết nối (backoff mũ). */
const TIMEOUT_MS = 30_000;
const MAX_RETRIES = 2;

export function createOpenAiClient(apiKey: string): AiClient {
  const sdk = new OpenAI({ apiKey, timeout: TIMEOUT_MS, maxRetries: MAX_RETRIES });
  return {
    async chat(req) {
      const res = await sdk.chat.completions.create({
        model: req.model,
        // Trích xuất / trả lời theo nguồn: cần ổn định, không cần sáng tạo (mặc định 1.0 → mỗi lần một kiểu).
        temperature: 0,
        messages: [
          { role: 'system', content: req.system },
          {
            role: 'user',
            content: req.images?.length
              ? [
                  { type: 'text', text: req.user },
                  ...req.images.map((url) => ({
                    type: 'image_url' as const,
                    image_url: { url, detail: 'high' as const },
                  })),
                ]
              : req.user,
          },
        ],
        response_format: {
          type: 'json_schema',
          json_schema: { name: req.schemaName, schema: req.jsonSchema, strict: true },
        },
      });
      const message = res.choices[0]?.message;
      return {
        content: message?.content ?? null,
        refusal: message?.refusal ?? null,
        inputTokens: res.usage?.prompt_tokens ?? 0,
        outputTokens: res.usage?.completion_tokens ?? 0,
      };
    },
    async embed(model, inputs) {
      const res = await sdk.embeddings.create({ model, input: inputs });
      const vectors = [...res.data].sort((a, b) => a.index - b.index).map((d) => d.embedding);
      return { vectors, tokens: res.usage?.total_tokens ?? 0 };
    },
  };
}
