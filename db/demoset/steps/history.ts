/*
 * Bước 3: lịch sử 2025–2026. Báo giá đi đúng vòng DRAFT → SENT → CONFIRMED (trigger kiểm giá vẫn chạy),
 * chỉ lùi mốc thời gian về quá khứ. Đoàn DONE, khách trong đoàn, feedback + điểm 1–5, ý kiến đáp án.
 */
import { HISTORY_FROM, HISTORY_TO, LOST_QUOTES, VOLUME } from '../data/history.js';
import { MARKET, PARTNERS, type MarketKey } from '../data/markets.js';
import { generateTrip, type EntityRef, type Respondent } from '../gen/feedback.js';
import { addDays, daysBetween, insertMany, log, rng, sha256, TODAY, vnTs, type Client, type Rng } from '../lib.js';
import { normalizeNationality, marketForCountry } from '../../../src/modules/ai/ait/nationality-map.js';
import { ratingOpinions } from '../../../src/modules/ai/ait/rating-opinions.js';
import type { Catalog } from './catalog.js';
import { createQuotation, type TemplateRow } from './tours.js';

/** Lỗi schema 0057: target_type VARCHAR(12) không chứa được 'VEHICLE_ROUTE' (13 ký tự) → bỏ ý kiến về tuyến xe cho tới khi sửa. */
let routeOk: boolean | null = null;
export const GOLD_VERSION = 'DEMOSET_GOLD_V1';
export interface AnswerRow { quotationNumber: string; template: string; market: MarketKey; hash: string; respondent: string; nationality: string; opinions: { rule: string | null; aspect: string; polarity: number; targetType: string; targetKey: string; targetId: number; quote: string }[] }

let qSeq = 0;
export const quoteNumber = (createdIso: string, prefix = 'H') => `BG-${createdIso.replaceAll('-', '')}-${prefix}${(++qSeq).toString(36).toUpperCase().padStart(3, '0')}`;

export interface TripDone {
  quotationId: number; tourId: number; groupId: number; number: string; template: TemplateRow; market: MarketKey; start: string; end: string; entities: EntityRef[]; pax: number;
}

const CANCEL_REASONS = [
  'Khách chọn đơn vị khác giá thấp hơn', 'Đoàn huỷ do không đủ số khách tối thiểu', 'Khách đổi điểm đến sang Thái Lan',
  'Đại lý không phản hồi sau 3 lần nhắc', 'Vé máy bay tăng giá, khách hoãn chuyến', 'Khách yêu cầu khách sạn 5 sao vượt ngân sách',
];

function partnerFor(r: Rng, market: MarketKey) {
  return r.pick(PARTNERS.filter((p) => p.market === market));
}

/** Một báo giá đã chốt + đoàn (trạng thái cuối do tham số), mọi mốc thời gian lùi về quá khứ. */
export async function bookedTrip(c: Client, cat: Catalog, tpl: TemplateRow, market: MarketKey, start: string, pax: number, r: Rng,
  groupStatus: 'DONE' | 'AWAITING_FEEDBACK' | 'RUNNING' | 'PREPARING', requestId: number | null = null, forceSeller?: string): Promise<TripDone> {
  const partner = partnerFor(r, market);
  const seller = forceSeller ?? (tpl.def.seller === 'SALE-01' ? (r.chance(0.75) ? 'SALE-01' : 'SALE-02') : (r.chance(0.75) ? 'SALE-02' : 'SALE-01'));
  const created = addDays(start, -r.int(35, 80));
  const sent = addDays(created, r.int(1, 4));
  const confirmed = addDays(sent, r.int(3, 15));
  const number = quoteNumber(created);
  const def = MARKET[market];
  const markup = Math.max(12, r.int(def.markup[0], def.markup[1]));
  const q = await createQuotation(c, cat, {
    template: tpl, partnerId: cat.partners[partner.code]!.id, marketId: cat.markets[market], sellerId: cat.users[seller]!,
    start, pax, markup, number, period: start >= '2027-01-01' ? 'B' : 'A', createdAt: vnTs(created, 9, r.int(0, 59)),
    validUntil: addDays(created, 30), pricingDate: created, nonce: `H${qSeq}`, requestId,
  });
  const sentTs = vnTs(sent, 10, r.int(0, 59));
  const confTs = vnTs(confirmed, 15, r.int(0, 59));
  await c.query(`UPDATE quotation SET status='SENT', sent_at=$2, export_snapshot=snapshot_quotation($1) WHERE id=$1`, [q.quotationId, sentTs]);
  await c.query(`UPDATE quotation SET status='CONFIRMED', confirmed_at=$2 WHERE id=$1`, [q.quotationId, confTs]);
  await insertMany(c, 'quotation_status_history', ['quotation_id', 'from_status', 'to_status', 'reason', 'changed_by', 'changed_at'], [
    [q.quotationId, null, 'DRAFT', 'Tạo báo giá từ tour mẫu', cat.users[seller], vnTs(created, 9)],
    [q.quotationId, 'DRAFT', 'SENT', 'Gửi khách', cat.users[seller], sentTs],
    [q.quotationId, 'SENT', 'CONFIRMED', 'Khách xác nhận', cat.users[seller], confTs],
  ], '');
  const name = `${number} · ${tpl.def.name}`;
  const done = groupStatus === 'DONE';
  const g = await insertMany(c, 'travel_group', ['name', 'tour_id', 'quotation_id', 'partner_agent_id', 'seller_id', 'start_date', 'end_date', 'status', 'completed_at', 'created_at'],
    [[name, q.tourId, q.quotationId, cat.partners[partner.code]!.id, cat.users[seller], start, q.end, groupStatus, done ? vnTs(addDays(q.end, 12), 17) : null, confTs]]);
  const gid = g[0]!;
  const hist: unknown[][] = [[gid, null, 'PREPARING', 'Tự tạo khi khách xác nhận báo giá v1', cat.users[seller], confTs]];
  if (groupStatus !== 'PREPARING') hist.push([gid, 'PREPARING', 'RUNNING', 'Đoàn bắt đầu', null, vnTs(start, 6)]);
  if (groupStatus === 'AWAITING_FEEDBACK' || done) hist.push([gid, 'RUNNING', 'AWAITING_FEEDBACK', 'Đoàn kết thúc', null, vnTs(addDays(q.end, 1), 6)]);
  if (done) hist.push([gid, 'AWAITING_FEEDBACK', 'DONE', 'Đã thu feedback', cat.users[seller], vnTs(addDays(q.end, 12), 17)]);
  await insertMany(c, 'group_status_history', ['group_id', 'from_status', 'to_status', 'reason', 'actor_id', 'created_at'], hist, '');
  return { quotationId: q.quotationId, tourId: q.tourId, groupId: gid, number, template: tpl, market, start, end: q.end, entities: q.entities, pax };
}

/** Ghi feedback + điểm + ý kiến đáp án (TEXT có đích + RATING như worker sinh). */
export async function writeFeedback(c: Client, cat: Catalog, trip: TripDone, people: Respondent[], importedAt: string, answers: AnswerRow[], writeOpinions = true) {
  const countries = (await c.query(`SELECT code, name FROM country`)).rows as { code: string; name: string }[];
  const markets = (await c.query(`SELECT id, countries FROM market_segment WHERE disabled = false ORDER BY sort_order, id`)).rows as { id: number; countries: string[] }[];
  const qMarket = cat.markets[trip.market];
  if (routeOk === null)
    routeOk = ((await c.query(`SELECT character_maximum_length AS n FROM information_schema.columns WHERE table_schema='bbk_travel' AND table_name='feedback_opinion' AND column_name='target_type'`)).rows[0]?.n ?? 99) >= 13;
  const guests = people.map((p) => [trip.groupId, p.name, p.nationality, false, 'DELIVERED']);
  await insertMany(c, 'group_guest', ['group_id', 'full_name', 'nationality', 'needs_visa', 'visa_status'], guests, '');
  const rows = people.map((p, i) => {
    const country = normalizeNationality(p.nationality, countries);
    const seg = marketForCountry(country, markets, qMarket);
    const source = MARKET[p.market].source === 'WENJUANXING' && trip.market === p.market ? 'WENJUANXING' : (i % 9 === 0 ? 'WEB_FORM' : 'GOOGLE_FORM');
    return [trip.quotationId, trip.groupId, source, importedAt.slice(0, 16), p.name, p.nationality, p.recommend, p.best, p.improve, p.consent,
      sha256(`${trip.number}|${i}|${p.name}`), source === 'WEB_FORM' ? null : cat.users['SALE-01'], importedAt, country, seg];
  });
  const ids = await insertMany(c, 'quotation_feedback',
    ['quotation_id', 'group_id', 'source', 'submitted_at_text', 'respondent_name', 'nationality', 'recommend_score', 'best_comment', 'improve_comment', 'contact_consent',
      'response_hash', 'imported_by', 'imported_at', 'country_code', 'market_segment_id'], rows);
  const scoreRows: unknown[][] = [];
  people.forEach((p, i) => { for (const [k, v] of Object.entries(p.ratings)) scoreRows.push([ids[i], k, v]); });
  await insertMany(c, 'quotation_feedback_score', ['feedback_id', 'criterion_code', 'rating'], scoreRows, '');
  if (!writeOpinions) return ids;

  const idOf = (e: { type: string; key: string }) =>
    e.type === 'HOTEL' ? cat.hotels[e.key]!.id : e.type === 'RESTAURANT' ? cat.restaurants[e.key]!.id
      : e.type === 'ATTRACTION' ? cat.attractions[e.key]!.id : e.type === 'VEHICLE_ROUTE' ? cat.routes[e.key]!.id : trip.tourId;
  const lineage = [trip.template.id, trip.template.id];
  const targets: Record<string, { type: string; id: number }[]> = { HOTEL: [], RESTAURANT: [], VEHICLE_ROUTE: [], TOUR: [{ type: 'TOUR', id: trip.tourId }] };
  const seen = new Set<string>();
  for (const e of trip.entities) {
    const k = `${e.type}:${e.key}`;
    if (seen.has(k) || !targets[e.type]) continue;
    seen.add(k);
    targets[e.type]!.push({ type: e.type, id: idOf(e) });
  }
  const crit: Record<string, string> = { HOTEL: 'HOTEL', MEAL: 'RESTAURANT', TRANSPORT: 'VEHICLE_ROUTE' };
  const op: unknown[][] = [];
  people.forEach((p, i) => {
    const fid = ids[i]!;
    const seg = rows[i]![14];
    for (const o of p.opinions) {
      if (o.targetType === 'VEHICLE_ROUTE' && !routeOk) continue;
      const tid = idOf({ type: o.targetType, key: o.target });
      op.push([fid, trip.quotationId, ...lineage, seg, 'TEXT', o.aspect, o.pol, false, o.intensity, 1, o.targetType, tid, o.day, true,
        o.quote, o.quoteVi, p.lang, 0.95, GOLD_VERSION]);
    }
    for (const [criterion, rating] of Object.entries(p.ratings)) {
      if (criterion === 'TRANSPORT' && !routeOk) continue;
      for (const x of ratingOpinions(rating, criterion, targets[crit[criterion] ?? 'TOUR']!))
        op.push([fid, trip.quotationId, ...lineage, seg, x.origin, x.aspect, x.polarity, false, x.intensity, x.weight, x.targetType, x.targetId, null, true, null, null, null, null, null]);
    }
    if (p.opinions.length)
      answers.push({ quotationNumber: trip.number, template: trip.template.def.key, market: p.market, hash: rows[i]![10] as string, respondent: p.name, nationality: p.nationality,
        opinions: p.opinions.map((o) => ({ rule: o.ruleId, aspect: o.aspect, polarity: o.pol, targetType: o.targetType, targetKey: o.target, targetId: idOf({ type: o.targetType, key: o.target }), quote: o.quote })) });
  });
  await insertMany(c, 'feedback_opinion',
    ['feedback_id', 'quotation_id', 'template_tour_id', 'root_tour_id', 'market_segment_id', 'origin', 'aspect', 'polarity', 'is_mixed', 'intensity', 'weight', 'target_type', 'target_id',
      'day_number', 'controllable', 'quote', 'quote_vi', 'language', 'confidence', 'extraction_version'], op, '');
  return ids;
}

export async function loadHistory(c: Client, cat: Catalog, templates: Record<string, TemplateRow>, answers: AnswerRow[]) {
  const r = rng(20261215);
  await c.query(`SET CONSTRAINTS ALL IMMEDIATE`);
  await c.query(`ALTER TABLE quotation DISABLE TRIGGER log_quotation_status`);
  await c.query(`SET CONSTRAINTS ALL DEFERRED`);
  const span = daysBetween(HISTORY_FROM, HISTORY_TO);
  let trips = 0, feedback = 0;
  {
    for (const [tk, market, n] of VOLUME) {
      for (let i = 0; i < n; i++) {
        // Rải đều theo thời gian (có nhiễu) để vừa có dữ liệu cũ vừa có dữ liệu mới.
        const start = addDays(HISTORY_FROM, Math.min(span, Math.round(((i + r.next()) / n) * span)));
        const pax = r.int(12, 30);
        const trip = await bookedTrip(c, cat, templates[tk]!, market, start, pax, r, 'DONE');
        // Đoàn Singapore hay ghép quốc tịch: 1/3 số đoàn có 4 khách Malaysia + 3 khách Trung Quốc.
        const mixed: [MarketKey, number][] | undefined =
          market === 'SG' && r.chance(0.35) ? [['MY', 4], ['CN', 3]] : market === 'TW' && r.chance(0.15) ? [['JP', 2]] : undefined;
        const people = generateTrip(r, { template: tk, market, date: start, pax, entities: trip.entities, ...(mixed ? { mixed } : {}) });
        const imported = vnTs(addDays(trip.end, r.int(3, 10)), 16, r.int(0, 59));
        await writeFeedback(c, cat, trip, people, imported, answers);
        trips++;
        feedback += people.length;
      }
    }
    /* Báo giá không thành: gửi rồi huỷ hoặc lưu trữ. */
    const keys = Object.keys(templates);
    for (let i = 0; i < LOST_QUOTES; i++) {
      const tpl = templates[r.pick(keys)]!;
      const market = r.pick(['CN', 'TW', 'KR', 'IN', 'MY', 'SG', 'HKMO'] as MarketKey[]);
      const start = addDays(HISTORY_FROM, r.int(30, span));
      const created = addDays(start, -r.int(30, 70));
      const partner = partnerFor(r, market);
      const seller = r.pick(['SALE-01', 'SALE-02']);
      const q = await createQuotation(c, cat, {
        template: tpl, partnerId: cat.partners[partner.code]!.id, marketId: cat.markets[market], sellerId: cat.users[seller]!,
        start, pax: r.int(10, 30), markup: 15, number: quoteNumber(created), period: 'A', createdAt: vnTs(created, 9), validUntil: addDays(created, 21),
        pricingDate: created, nonce: `L${i}`,
      });
      const sent = vnTs(addDays(created, 2), 10);
      await c.query(`UPDATE quotation SET status='SENT', sent_at=$2, export_snapshot=snapshot_quotation($1) WHERE id=$1`, [q.quotationId, sent]);
      const cancel = i % 3 !== 0;
      const at = vnTs(addDays(created, r.int(7, 25)), 11);
      if (cancel) await c.query(`UPDATE quotation SET status='CANCELLED', cancelled_at=$2, cancel_reason=$3 WHERE id=$1`, [q.quotationId, at, r.pick(CANCEL_REASONS)]);
      else await c.query(`UPDATE quotation SET status='ARCHIVED', archived_at=$2, status_reason='Hết hạn, khách không phản hồi' WHERE id=$1`, [q.quotationId, at]);
      await insertMany(c, 'quotation_status_history', ['quotation_id', 'from_status', 'to_status', 'reason', 'changed_by', 'changed_at'], [
        [q.quotationId, null, 'DRAFT', 'Tạo báo giá từ tour mẫu', cat.users[seller], vnTs(created, 9)],
        [q.quotationId, 'DRAFT', 'SENT', 'Gửi khách', cat.users[seller], sent],
        [q.quotationId, 'SENT', cancel ? 'CANCELLED' : 'ARCHIVED', cancel ? 'Khách huỷ' : 'Lưu trữ', cat.users[seller], at],
      ], '');
    }
  }
  await c.query(`SET CONSTRAINTS ALL IMMEDIATE`);
  await c.query(`ALTER TABLE quotation ENABLE TRIGGER log_quotation_status`);
  await c.query(`SET CONSTRAINTS ALL DEFERRED`);
  log(`Lịch sử: ${trips} đoàn đã đi, ${feedback} phản hồi, ${LOST_QUOTES} báo giá không thành (tính đến ${TODAY}).`);
}
