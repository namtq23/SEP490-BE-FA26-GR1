/* eslint-disable no-console -- script dòng lệnh, in tiến trình ra terminal */
/*
 * Kiểm chứng: AI có tìm ra đúng các "sự thật" đã cài trong feedback không?
 *   npx tsx db/demoset/verify.ts            → bảng điểm sở thích thị trường so với kỳ vọng
 *   npx tsx db/demoset/verify.ts --opinions → so ý kiến model đã tách (bản không phải đáp án) với answer-key.json
 */
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { pool } from './lib.js';

const OUT = join(dirname(fileURLToPath(import.meta.url)), 'out');
const truths = JSON.parse(readFileSync(join(OUT, 'truths.json'), 'utf8')) as { id: string; truth: string; markets: string[] | 'ALL'; targets: string[]; aspect: string; expectedSign: number }[];
const refs = JSON.parse(readFileSync(join(OUT, 'refs.json'), 'utf8'));
const typeOf = (key: string) => (key.startsWith('V-') ? ['VEHICLE_ROUTE', refs.entities.routes] : key.includes('-H') ? ['HOTEL', refs.entities.hotels] : key.includes('-R') ? ['RESTAURANT', refs.entities.restaurants] : ['ATTRACTION', refs.entities.attractions]) as [string, Record<string, { id: number; name: string }>];

const p = pool();
const c = await p.connect();
try {
  if (!process.argv.includes('--opinions')) {
    const stats = (await c.query(`SELECT s.market_segment_id, m.code, s.target_type, s.target_id, s.aspect, s.score::float, s.confidence, s.group_count
      FROM market_preference_stat s LEFT JOIN market_segment m ON m.id = s.market_segment_id`)).rows;
    let pass = 0, total = 0;
    console.log('Quy luật | Thị trường | Dịch vụ | Khía cạnh | Kỳ vọng | Điểm | Độ tin cậy | Số đoàn | Kết quả');
    for (const t of truths) {
      if (t.targets.includes('TOUR')) continue;
      const markets = t.markets === 'ALL' ? [null] : t.markets;
      for (const m of markets) for (const key of t.targets.slice(0, 4)) {
        const [type, map] = typeOf(key);
        const ent = map[key];
        if (!ent) continue;
        const s = stats.find((x) => x.target_type === type && Number(x.target_id) === ent.id && x.aspect === t.aspect && (m === null ? x.market_segment_id === null : x.code === m));
        if (!s) { console.log(`${t.id} | ${m ?? 'Tất cả'} | ${ent.name} | ${t.aspect} | ${t.expectedSign > 0 ? '+' : '−'} | – | (chưa có dữ liệu) | 0 | ·`); continue; }
        const historical = t.id.endsWith('-OLD');
        if (historical) { console.log(`${t.id} | ${m ?? 'Tất cả'} | ${ent.name} | ${t.aspect} | (dữ liệu cũ) | ${s.score.toFixed(2)} | ${s.confidence} | ${s.group_count} | bị dữ liệu mới lấn át: điểm hiện tại phải dương`); continue; }
        total++;
        const ok = Math.sign(s.score) === t.expectedSign;
        if (ok) pass++;
        const flag = s.confidence !== 'WEAK' && Math.abs(s.score) >= 0.3 ? (s.score < 0 ? 'RỦI RO' : 'ĐIỂM MẠNH') : '';
        console.log(`${t.id} | ${m ?? 'Tất cả'} | ${ent.name} | ${t.aspect} | ${t.expectedSign > 0 ? '+' : '−'} | ${s.score.toFixed(2)} | ${s.confidence} | ${s.group_count} | ${ok ? 'ĐÚNG' : 'SAI'} ${flag}`);
      }
    }
    console.log(`\nĐúng chiều: ${pass}/${total}`);
  } else {
    const key = JSON.parse(readFileSync(join(OUT, 'answer-key.json'), 'utf8')).rows as { hash: string; opinions: { aspect: string; polarity: number; targetType: string; targetId: number }[] }[];
    const byHash = new Map(key.map((r) => [r.hash, r]));
    const rows = (await c.query(`SELECT f.response_hash, o.aspect, o.polarity, o.target_type, o.target_id, o.extraction_version
      FROM feedback_opinion o JOIN quotation_feedback f ON f.id = o.feedback_id
      WHERE o.origin = 'TEXT' AND coalesce(o.extraction_version,'') <> 'DEMOSET_GOLD_V1'`)).rows;
    const got = new Map<string, typeof rows>();
    for (const r of rows) got.set(r.response_hash, [...(got.get(r.response_hash) ?? []), r]);
    let tp = 0, fp = 0, fn = 0, aspectOnly = 0;
    for (const [hash, list] of got) {
      const gold = byHash.get(hash)?.opinions ?? [];
      const used = new Set<number>();
      for (const o of list) {
        const i = gold.findIndex((g, j) => !used.has(j) && g.aspect === o.aspect && g.polarity === o.polarity && (g.targetType === o.target_type && (g.targetType === 'TOUR' || g.targetId === Number(o.target_id))));
        if (i >= 0) { used.add(i); tp++; } else { fp++; if (gold.some((g) => g.aspect === o.aspect && g.polarity === o.polarity)) aspectOnly++; }
      }
      fn += gold.length - used.size;
    }
    const prec = tp / Math.max(1, tp + fp), rec = tp / Math.max(1, tp + fn);
    console.log(`Phản hồi đã được model tách: ${got.size}`);
    console.log(`Khớp hoàn toàn (khía cạnh + chiều + đúng dịch vụ): ${tp}; thừa: ${fp} (trong đó ${aspectOnly} đúng khía cạnh/chiều nhưng sai hoặc thiếu dịch vụ); bỏ sót: ${fn}`);
    console.log(`Precision ${(prec * 100).toFixed(1)}% · Recall ${(rec * 100).toFixed(1)}% · F1 ${((2 * prec * rec) / Math.max(1e-9, prec + rec) * 100).toFixed(1)}%`);
  }
} finally {
  c.release();
  await p.end();
}
