/** Hợp đồng tối thiểu với nhà cung cấp model — test dùng client giả, không gọi OpenAI thật. */
export interface ChatRequest {
  model: string;
  system: string;
  user: string;
  /** Tên + JSON Schema cho Structured Outputs (strict). */
  schemaName: string;
  jsonSchema: Record<string, unknown>;
  /** Ảnh gửi kèm (data URL PNG/JPEG) — model đọc chữ trong ảnh, vd trang PDF scan. */
  images?: string[];
}

export interface ChatResult {
  /** Chuỗi JSON đúng schema; null khi model từ chối. */
  content: string | null;
  refusal: string | null;
  inputTokens: number;
  outputTokens: number;
}

export interface EmbedResult {
  vectors: number[][];
  tokens: number;
}

export interface AiClient {
  chat(req: ChatRequest): Promise<ChatResult>;
  embed(model: string, inputs: string[]): Promise<EmbedResult>;
}

/** Tính năng gọi model — ghi vào ai_call_log.feature. */
export type AiFeature =
  | 'AIR_PARSE'
  | 'AIR_SUGGEST'
  | 'AIR_ADAPT'
  | 'AIR_OCR'
  | 'AQA_ASK'
  | 'AQA_OCR'
  | 'EMBED'
  | 'AIT_OPINION'
  | 'AIT_TAG'
  | 'AIT_PLAN';

export const EMBEDDING_DIMENSIONS = 1536;
