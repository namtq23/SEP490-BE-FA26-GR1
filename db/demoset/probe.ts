/* eslint-disable no-console -- script dòng lệnh, in tiến trình ra terminal */
/*
 * Gọi API AI cho các yêu cầu trình diễn và in tóm tắt (kiểm tra + lấy số liệu cho kịch bản demo).
 *   npx tsx db/demoset/probe.ts [MÃ_YÊU_CẦU] [--drafts]
 * API_URL mặc định http://localhost:3100/api/v1 (API chạy trên DB bbk_demoset).
 */
import { readFileSync, writeFileSync } from 'node:fs';

const BASE = process.env.API_URL ?? 'http://localhost:3100/api/v1';
const refs = JSON.parse(readFileSync(new URL('./out/refs.json', import.meta.url), 'utf8'));
const lr = await fetch(`${BASE}/auth/login`, {
  method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ login: 'SALE-01', password: 'Dev@123456' }),
});
const lj = (await lr.json()) as { accessToken?: string; token?: string; data?: { accessToken?: string } };
const token = lj.accessToken ?? lj.token ?? lj.data?.accessToken;
if (!token) throw new Error(`Đăng nhập lỗi: ${JSON.stringify(lj)}`);
const call = async (method: string, path: string, body?: unknown) => {
  const r = await fetch(`${BASE}${path}`, {
    method, headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' }, ...(body ? { body: JSON.stringify(body) } : {}),
  });
  const t = await r.text();
  return { status: r.status, body: t ? JSON.parse(t) : null };
};

const args = process.argv.slice(2);
const only = args.find((a) => !a.startsWith('--'));
const withDrafts = args.includes('--drafts');
const out: Record<string, unknown> = {};
for (const [code, id] of Object.entries(refs.requests as Record<string, number>)) {
  if (only && code !== only) continue;
  const s = await call('POST', `/tour-requests/${id}/ai/suggestions`, { refresh: true, limit: 3 });
  const entry: Record<string, unknown> = { suggestions: s };
  out[code] = entry;
  console.log(`\n=== ${code} (yêu cầu #${id}) gợi ý: HTTP ${s.status}`);
  if (s.status !== 200) console.log(JSON.stringify(s.body).slice(0, 400));
  for (const x of s.body?.candidates ?? []) {
    const mf = x.marketFit ?? {};
    const sp = Object.entries(x.scoreParts ?? {}).map(([k, v]) => `${k} ${Number(v).toFixed(2)}`).join(', ');
    const over = x.estimate?.withinBudget === false ? ' (VƯỢT ngân sách)' : '';
    console.log(`  ${x.rank}. #${x.tourId} ${x.name} | điểm ${x.score} [${sp}] | ${x.estimate?.pricePerPerson ?? '-'} USD/khách${over} | TT ${mf.marketSegment?.name ?? '-'} ${mf.value?.toFixed?.(2) ?? '-'} ${mf.confidence ?? ''} (${mf.groupCount ?? 0} đoàn)`);
    for (const r of x.risks ?? []) console.log(`     RỦI RO  ${r.target?.name} · ${r.aspect} ${r.score} · ngày ${r.dayNumbers} · "${r.quotes?.[0]?.quoteVi ?? ''}"`);
    for (const r of (x.strengths ?? []).slice(0, 3)) console.log(`     MẠNH    ${r.target?.name} · ${r.aspect} ${r.score}`);
    for (const f of x.fixes ?? []) console.log(`     ĐỀ XUẤT ${JSON.stringify(f).slice(0, 240)}`);
  }
  if (withDrafts) {
    const top = s.body?.candidates?.[0]?.tourId;
    const modes: [string, Record<string, unknown>][] = [
      ['FROM_TEMPLATE', { mode: 'FROM_TEMPLATE', ...(top ? { baseTourId: top } : {}), applyFixes: true }],
      ['FROM_CUSTOMER', { mode: 'FROM_CUSTOMER' }],
      ['COMPOSE', { mode: 'COMPOSE' }],
    ];
    for (const [mode, body] of modes) {
      const d = await call('POST', `/tour-requests/${id}/ai/drafts`, body);
      entry[mode] = d;
      const b = d.body ?? {};
      const viol = (b.violations ?? b.validation?.violations ?? []).map((v: { code?: string; type?: string }) => v.code ?? v.type).join(',');
      const ok = `#${b.id} điểm ${b.score} · ${b.estimate?.pricePerPerson ?? '-'} USD · ${b.days?.length ?? b.plan?.days?.length ?? '?'} ngày · ${b.operations?.length ?? b.ops?.length ?? 0} thao tác${viol ? ` · cảnh báo ${viol}` : ''}`;
      console.log(`  NHÁP ${mode}: HTTP ${d.status} ${d.status >= 300 ? JSON.stringify(b).slice(0, 300) : ok}`);
    }
  }
}
writeFileSync(new URL('./out/probe.json', import.meta.url), JSON.stringify(out, null, 1));
