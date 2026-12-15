/* Tiện ích dùng chung cho bộ seed demoset: PRNG cố định, ngày tháng, chèn hàng loạt. */
import pg from 'pg';
import { createHash } from 'node:crypto';

pg.types.setTypeParser(pg.types.builtins.INT8, (v) => Number(v));
pg.types.setTypeParser(pg.types.builtins.NUMERIC, (v) => Number(v));
pg.types.setTypeParser(pg.types.builtins.DATE, (v) => v);

export const TODAY = process.env.DEMOSET_TODAY ?? '2026-12-15';
export const DB_URL =
  process.env.DATABASE_URL ?? 'postgres://bbk:bbk_dev_password@localhost:5433/bbk_demoset';

/** PRNG có hạt giống: chạy lại seed ra đúng dữ liệu cũ. */
export function rng(seed: number) {
  let a = seed >>> 0;
  const next = () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return {
    next,
    int: (min: number, max: number) => min + Math.floor(next() * (max - min + 1)),
    pick: <T>(arr: readonly T[]): T => arr[Math.floor(next() * arr.length)]!,
    chance: (p: number) => next() < p,
    shuffle: <T>(arr: T[]): T[] => {
      const a2 = [...arr];
      for (let i = a2.length - 1; i > 0; i--) {
        const j = Math.floor(next() * (i + 1));
        [a2[i], a2[j]] = [a2[j]!, a2[i]!];
      }
      return a2;
    },
    /** Phân phối chuẩn xấp xỉ (Box–Muller). */
    normal: (mean: number, sd: number) => {
      const u = Math.max(next(), 1e-9);
      const v = next();
      return mean + sd * Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
    },
  };
}
export type Rng = ReturnType<typeof rng>;

export const addDays = (iso: string, n: number) => {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};
export const daysBetween = (a: string, b: string) =>
  Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000);
/** Mốc giờ Việt Nam (+07) cho một ngày + giờ. */
export const vnTs = (iso: string, hour = 9, minute = 0) =>
  `${iso} ${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}:00+07`;
export const sha256 = (s: string) => createHash('sha256').update(s).digest('hex');
export const round = (x: number, step: number) => Math.round(x / step) * step;

export type Client = pg.PoolClient;
export function pool() {
  return new pg.Pool({ connectionString: DB_URL, max: 4, options: '-c search_path=bbk_travel,public' });
}

/** INSERT nhiều dòng một lần (chia lô theo giới hạn tham số), trả về id theo đúng thứ tự. */
export async function insertMany(
  c: Client,
  table: string,
  cols: string[],
  rows: unknown[][],
  returning = 'id',
): Promise<number[]> {
  const ids: number[] = [];
  const per = Math.max(1, Math.floor(60000 / cols.length));
  for (let i = 0; i < rows.length; i += per) {
    const chunk = rows.slice(i, i + per);
    const params: unknown[] = [];
    const values = chunk
      .map((r) => `(${r.map((v) => (params.push(v), `$${params.length}`)).join(',')})`)
      .join(',');
    const res = await c.query(
      `INSERT INTO ${table} (${cols.join(',')}) VALUES ${values}${returning ? ` RETURNING ${returning}` : ''}`,
      params,
    );
    if (returning) for (const r of res.rows) ids.push(r.id);
  }
  return ids;
}

export async function one<T = Record<string, unknown>>(c: Client, q: string, p: unknown[] = []) {
  const r = await c.query(q, p);
  return r.rows[0] as T;
}

// eslint-disable-next-line no-console -- script dòng lệnh
export const log = (...a: unknown[]) => console.log('[demoset]', ...a);
