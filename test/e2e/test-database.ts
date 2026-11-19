import { existsSync, readFileSync } from 'node:fs';

/**
 * DB riêng cho e2e: cùng server với DB dev nhưng tên có hậu tố `_test` (vd `bbk_travel_test`),
 * để chạy e2e không ghi dữ liệu rác vào DB đang dùng cho app. Ghi đè bằng `E2E_DATABASE_URL`.
 */
export function e2eDatabaseUrl(): string {
  if (process.env.E2E_DATABASE_URL) return process.env.E2E_DATABASE_URL;
  const base = process.env.DATABASE_URL ?? readDotEnv('DATABASE_URL');
  if (!base) throw new Error('Thiếu DATABASE_URL (hoặc E2E_DATABASE_URL) để tạo DB e2e.');
  const url = new URL(base);
  const name = url.pathname.replace(/^\//, '');
  if (!name.endsWith('_test')) url.pathname = `/${name}_test`;
  return url.toString();
}

function readDotEnv(key: string): string | undefined {
  if (!existsSync('.env')) return undefined;
  const line = readFileSync('.env', 'utf8')
    .split('\n')
    .find((l) => l.trim().startsWith(`${key}=`));
  return line?.slice(line.indexOf('=') + 1).trim();
}
