import { existsSync } from 'node:fs';
import { z } from 'zod';

// Biến môi trường thật luôn được ưu tiên hơn file .env.
if (existsSync('.env')) process.loadEnvFile('.env');

const booleanFlag = z
  .enum(['0', '1', 'true', 'false'])
  .default('0')
  .transform((v) => v === '1' || v === 'true');

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().positive().default(3000),
  LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),
  CORS_ORIGINS: z
    .string()
    .default('http://localhost:5173,http://localhost:5174')
    .transform((v) =>
      v
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean),
    ),
  TRUST_PROXY: booleanFlag,
  DATABASE_URL: z.url(),
  DB_POOL_MAX: z.coerce.number().int().positive().default(10),
  JWT_SECRET: z.string().min(32, 'JWT_SECRET phải có ít nhất 32 ký tự'),
  JWT_EXPIRES_IN: z.string().default('8h'),
  BCRYPT_ROUNDS: z.coerce.number().int().min(4).max(15).default(10),
  LOGIN_RATE_LIMIT_MAX: z.coerce.number().int().positive().default(10),
  LOGIN_RATE_LIMIT_WINDOW_MS: z.coerce
    .number()
    .int()
    .positive()
    .default(15 * 60 * 1000),
  // Email (SMTP) — gửi email chào mừng khi tạo người dùng; bỏ trống SMTP_HOST để tắt.
  SMTP_HOST: z.string().optional(),
  SMTP_PORT: z.coerce.number().int().positive().default(587),
  SMTP_USER: z.string().optional(),
  SMTP_PASS: z.string().optional(),
  SMTP_FROM: z.string().optional(),
  FRONTEND_URL: z.string().default('http://localhost:5174'),
  // Gợi ý địa chỉ (form NCC): Việt Nam qua Goong (bỏ trống → OpenStreetMap), nước khác qua Photon / Nominatim.
  GOONG_API_KEY: z.string().optional(),
  /** Photon (komoot): gợi ý khi gõ từ dữ liệu OpenStreetMap — nguồn chính cho nước ngoài / VN khi không có Goong. */
  PHOTON_URL: z.url().default('https://photon.komoot.io'),
  NOMINATIM_URL: z.url().default('https://nominatim.openstreetmap.org'),
  /** Nominatim yêu cầu User-Agent nhận diện ứng dụng (+ email liên hệ nếu có). */
  GEO_USER_AGENT: z.string().default('BBK-Travel/0.1 (bbk-travel-api)'),
  NOMINATIM_EMAIL: z.string().optional(),
  // Trợ lý AI (spec BE-AIR §5.1): tắt → mọi /ai/* trả 503.
  AI_ENABLED: booleanFlag,
  AIT_ENABLED: booleanFlag,
  /** Chỉ local: dùng client AI giả (không gọi OpenAI, không tốn tiền) để chạy thử luồng. Cấm khi production. */
  AI_FAKE: booleanFlag,
  AI_PLAN_MODEL: z
    .string()
    .trim()
    .transform((v) => v || undefined)
    .optional(),
  AI_OPINION_MODEL: z
    .string()
    .trim()
    .transform((v) => v || undefined)
    .optional(),
  OPENAI_API_KEY: z.string().optional(),
  OPENAI_CHAT_MODEL: z.string().optional(),
  OPENAI_EMBEDDING_MODEL: z.string().default('text-embedding-3-small'),
  /** Model đọc ảnh trang PDF (OCR → Markdown); gpt-4o tính ít token ảnh hơn gpt-4o-mini. */
  OPENAI_VISION_MODEL: z.string().default('gpt-4o'),
  /** Số trang ảnh tối đa OCR cho mỗi file PDF. */
  AI_PDF_OCR_MAX_PAGES: z.coerce.number().int().min(0).max(40).default(15),
  AI_MAX_INPUT_CHARS: z.coerce.number().int().positive().default(12000),
  AI_DAILY_TOKEN_BUDGET: z.coerce.number().int().positive().default(2_000_000),
  AI_WORKER_ENABLED: z
    .enum(['0', '1', 'true', 'false'])
    .default('1')
    .transform((v) => v === '1' || v === 'true'),
});

export type Env = z.infer<typeof envSchema>;

export function loadEnv(source: NodeJS.ProcessEnv = process.env): Env {
  const parsed = envSchema.safeParse(source);
  if (!parsed.success) {
    const issues = parsed.error.issues.map((i) => `  - ${i.path.join('.')}: ${i.message}`).join('\n');
    throw new Error(`Cấu hình môi trường không hợp lệ:\n${issues}`);
  }
  if (parsed.data.AI_FAKE && parsed.data.NODE_ENV === 'production')
    throw new Error('Cấu hình môi trường không hợp lệ:\n  - AI_FAKE: Không được bật khi NODE_ENV=production');
  // Bật AI thì bắt buộc có khoá và model chat (trừ khi chạy AI giả).
  if (parsed.data.AI_ENABLED && !parsed.data.AI_FAKE) {
    const missing = (['OPENAI_API_KEY', 'OPENAI_CHAT_MODEL'] as const).filter((k) => !parsed.data[k]);
    if (missing.length) {
      const issues = missing.map((k) => `  - ${k}: Bắt buộc khi AI_ENABLED=true`).join('\n');
      throw new Error(`Cấu hình môi trường không hợp lệ:\n${issues}`);
    }
  }
  return parsed.data;
}
