import type { Kysely } from 'kysely';
import type { DB } from '../../src/db/generated/db.js';

const DAY_MS = 86_400_000;

/**
 * Seed demo (`db/demo/02_seed_demo.sql`) dời mọi mốc tháng 12/2026 thêm `shift` ngày để giá còn hiệu lực khi
 * chạy muộn hơn. Seed chỉ chạy một lần trên mỗi DB, nên đọc độ dời từ chính DB (mùa DEMO_DEC bắt đầu
 * `2026-12-01 + shift`) chứ không tính theo hôm nay — đúng cả với DB CI mới lẫn DB test đã seed từ trước.
 */
export async function demoShiftDays(db: Kysely<DB>): Promise<number> {
  const season = await db
    .selectFrom('season')
    .select('startDate')
    .where('code', '=', 'DEMO_DEC')
    .executeTakeFirstOrThrow();
  // pg trả DATE dạng chuỗi YYYY-MM-DD (src/db/database.ts).
  return Math.round(
    (Date.parse(`${season.startDate}T00:00:00Z`) - Date.parse('2026-12-01T00:00:00Z')) / DAY_MS,
  );
}

/** Ngày gốc của kịch bản demo (vd `2026-12-10`) sau khi dời theo seed. */
export function demoDate(original: string, shiftDays: number): string {
  return new Date(Date.parse(`${original}T00:00:00Z`) + shiftDays * DAY_MS).toISOString().slice(0, 10);
}
