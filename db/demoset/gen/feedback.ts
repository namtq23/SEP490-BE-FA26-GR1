/*
 * Sinh phản hồi khách cho một chuyến đi từ QUY LUẬT (data/history.ts). Hàm thuần: cùng hạt giống → cùng kết quả.
 * Mỗi ý kiến sinh ra đồng thời là một dòng đáp án (target, khía cạnh, chiều, câu trích).
 */
import { RULES, type Rule } from '../data/history.js';
import { MARKET, NAMES, type Lang, type MarketKey } from '../data/markets.js';
import { PHRASES, nameFor, type Aspect, type Phrase } from '../data/phrases.js';
import type { Rng } from '../lib.js';

export interface EntityRef { key: string; type: 'HOTEL' | 'RESTAURANT' | 'ATTRACTION' | 'VEHICLE_ROUTE'; day: number; names: { vi: string; en: string; zh: string | null } }
export interface GoldOpinion { ruleId: string | null; aspect: Aspect; pol: 1 | -1; intensity: number; target: string; targetType: string; day: number | null; quote: string; quoteVi: string }
export interface Respondent {
  name: string;
  nationality: string;
  market: MarketKey;
  lang: Lang;
  opinions: GoldOpinion[];
  best: string | null;
  improve: string | null;
  ratings: Record<string, number>;
  recommend: number;
  consent: boolean;
}
export interface TripInput { template: string; market: MarketKey; date: string; pax: number; entities: EntityRef[]; mixed?: [MarketKey, number][] }

const SEP: Record<Lang, string> = { zh: '，', 'zh-TW': '，', ko: '. ', en: '. ', ja: '。' };
const END: Record<Lang, string> = { zh: '。', 'zh-TW': '。', ko: '.', en: '.', ja: '' };

function personName(r: Rng, m: MarketKey) {
  const n = NAMES[m];
  return n.order === 'east' ? `${r.pick(n.last)}${r.pick(n.first)}` : `${r.pick(n.first)} ${r.pick(n.last)}`;
}

function phrase(r: Rng, aspect: Aspect, pol: number, lang: Lang, variant?: string): Phrase | null {
  const keys = variant ? [`${aspect}:${pol}:${variant}`, `${aspect}:${pol}`] : [`${aspect}:${pol}`];
  for (const k of keys) {
    const bank = PHRASES[k]?.[lang] ?? (lang === 'ja' || lang === 'ko' ? PHRASES[k]?.en : undefined);
    if (bank?.length) return r.pick(bank);
  }
  return null;
}

const ruleApplies = (rule: Rule, market: MarketKey, template: string, date: string) =>
  (rule.markets === 'ALL' || rule.markets.includes(market)) &&
  (!rule.templates || rule.templates.includes(template)) &&
  (!rule.from || date >= rule.from) &&
  (!rule.to || date <= rule.to);

/** Sinh các khách trả lời cho một chuyến. */
export function generateTrip(r: Rng, trip: TripInput): Respondent[] {
  const total = Math.max(5, Math.round(trip.pax * (0.45 + r.next() * 0.35)));
  const slots: MarketKey[] = [];
  for (const [m, n] of trip.mixed ?? []) for (let i = 0; i < n; i++) slots.push(m);
  while (slots.length < total) slots.push(trip.market);
  return r.shuffle(slots).map((m) => respondent(r, trip, m));
}

function respondent(r: Rng, trip: TripInput, market: MarketKey): Respondent {
  const def = MARKET[market];
  const lang = def.lang;
  const ops: GoldOpinion[] = [];
  const used = new Set<string>();
  const negTargets = new Set<string>();
  const byKey = new Map(trip.entities.map((e) => [e.key, e]));
  const add = (ruleId: string | null, aspect: Aspect, pol: 1 | -1, int: [number, number], target: string, variant?: string) => {
    const dedupe = `${target}:${aspect}`;
    if (used.has(dedupe)) return;
    const ent = target === 'TOUR' ? null : byKey.get(target);
    const p = phrase(r, aspect, pol, lang, variant);
    if (!p || (target !== 'TOUR' && !ent)) return;
    const n = ent ? nameFor(lang, ent.names) : '';
    const quote = p[0].replace('{n}', n);
    if (!quote.includes(n) && ent) return;
    used.add(dedupe);
    if (pol < 0) negTargets.add(target);
    ops.push({
      ruleId, aspect, pol, intensity: r.int(int[0], int[1]), target,
      targetType: ent ? ent.type : 'TOUR', day: ent?.day ?? null,
      quote, quoteVi: p[1].replace('{n}', ent?.names.vi ?? ''),
    });
  };
  /* Khách không viết vẫn chấm điểm theo trải nghiệm: dịch vụ tệ kéo điểm tiêu chí liên quan của cả đoàn. */
  const silent: Record<string, number> = {};
  const CRIT: Partial<Record<Aspect, string>> = { HOTEL_QUALITY: 'HOTEL', FOOD_DIETARY: 'MEAL', FOOD_TASTE: 'MEAL', FOOD_QUALITY: 'MEAL', PACE: 'ITINERARY', ROUTE: 'ITINERARY', ATTRACTION: 'ITINERARY', TRANSPORT: 'TRANSPORT', SHOPPING: 'VALUE' };
  for (const rule of RULES) {
    if (!ruleApplies(rule, market, trip.template, trip.date)) continue;
    for (const t of rule.targets) {
      if (t !== 'TOUR' && !byKey.has(t)) continue;
      if (r.chance(rule.p)) add(rule.id, rule.aspect, rule.pol, rule.int, t, rule.variant);
      const crit = CRIT[rule.aspect];
      if (crit && rule.pol < 0 && r.chance(Math.min(0.85, rule.p * 1.6))) silent[crit] = Math.max(-1.6, (silent[crit] ?? 0) - 1.2);
      if (crit && rule.pol > 0 && r.chance(rule.p)) silent[crit] = Math.min(0.5, (silent[crit] ?? 0) + 0.3);
    }
  }
  /* Nền: khen hướng dẫn viên / tổng thể / một điểm tham quan, không đụng dịch vụ đang bị chê. */
  if (r.chance(0.35)) add(null, 'GUIDE', 1, [2, 3], 'TOUR');
  if (r.chance(0.22)) add(null, 'OVERALL', 1, [2, 3], 'TOUR');
  if (r.chance(0.08)) add(null, 'VALUE', 1, [1, 2], 'TOUR');
  if (r.chance(0.05)) add(null, 'VALUE', -1, [1, 2], 'TOUR');
  const negRuled = new Set(
    RULES.filter((x) => x.pol < 0 && ruleApplies(x, market, trip.template, trip.date)).flatMap((x) => x.targets),
  );
  const pool = trip.entities.filter((e) => e.type === 'ATTRACTION' && !negRuled.has(e.key));
  if (pool.length && r.chance(0.2)) add(null, 'ATTRACTION', 1, [1, 2], r.pick(pool).key);
  const hotels = trip.entities.filter((e) => e.type === 'HOTEL' && !negRuled.has(e.key));
  if (hotels.length && r.chance(0.1)) add(null, 'HOTEL_QUALITY', 1, [1, 2], r.pick(hotels).key);

  /* Câu chữ: khen vào ô "hài lòng nhất", chê vào ô "cần cải thiện". */
  const join = (xs: GoldOpinion[]) => (xs.length ? xs.map((o) => o.quote).join(SEP[lang]) + END[lang] : null);
  const best = join(ops.filter((o) => o.pol > 0));
  const improve = join(ops.filter((o) => o.pol < 0));

  /* Điểm 1–5 theo tiêu chí: lệch xuống khi có ý chê thuộc nhóm đó. */
  const neg = (aspects: Aspect[]) => ops.some((o) => o.pol < 0 && aspects.includes(o.aspect));
  const base = def.rating + r.normal(0, 0.4);
  const clamp = (x: number) => Math.max(1, Math.min(5, Math.round(x)));
  const adj = (crit: string, mentioned: boolean, penalty: number) => (mentioned ? -penalty : (silent[crit] ?? 0));
  const ratings: Record<string, number> = {
    GUIDE: clamp(base + 0.25),
    ITINERARY: clamp(base + adj('ITINERARY', neg(['PACE', 'ROUTE']), 1.3) - (neg(['SHOPPING']) ? 0.6 : 0)),
    HOTEL: clamp(base + adj('HOTEL', neg(['HOTEL_QUALITY']), 1.8)),
    MEAL: clamp(base + adj('MEAL', neg(['FOOD_DIETARY', 'FOOD_TASTE', 'FOOD_QUALITY']), 1.7)),
    TRANSPORT: clamp(base + adj('TRANSPORT', neg(['TRANSPORT']), 1.5)),
    SAFETY: clamp(base + 0.15),
    VALUE: clamp(base + adj('VALUE', neg(['SHOPPING', 'VALUE']), 0.9)),
    OVERALL: clamp(base - 0.35 * ops.filter((o) => o.pol < 0).length),
  };
  const recommend = Math.max(0, Math.min(10, Math.round((ratings.OVERALL! - 1) * 2.4 + r.normal(0.5, 0.9))));
  return {
    name: personName(r, market),
    nationality: r.pick(def.nationality),
    market,
    lang,
    opinions: ops,
    best,
    improve,
    ratings,
    recommend,
    consent: r.chance(0.6),
  };
}
