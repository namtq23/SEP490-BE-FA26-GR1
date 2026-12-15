/* Bước 4: dữ liệu đang chạy (15/12/2026): yêu cầu tour, báo giá các trạng thái, đoàn đang chạy/chờ feedback + file CSV. */
import { mkdirSync, writeFileSync } from 'node:fs';
import { REQUESTS, FILLER, LIVE_GROUPS, type RequestDef } from '../data/current.js';
import { AREAS } from '../data/catalog.js';
import { MARKET, PARTNERS } from '../data/markets.js';
import { generateTrip } from '../gen/feedback.js';
import { addDays, insertMany, log, one, rng, TODAY, vnTs, type Client } from '../lib.js';
import type { Catalog } from './catalog.js';
import { bookedTrip, quoteNumber, type AnswerRow } from './history.js';
import { createQuotation, type TemplateRow } from './tours.js';

const PROVINCE: Record<string, string> = {
  HN: 'Hà Nội', QN: 'Quảng Ninh', NB: 'Ninh Bình', LC: 'Lào Cai', HU: 'Huế', DN: 'Đà Nẵng', NT: 'Khánh Hòa', DL: 'Lâm Đồng', SG: 'TP. Hồ Chí Minh', CT: 'Cần Thơ', PQ: 'An Giang',
};

function extraction(req: RequestDef) {
  const partner = PARTNERS.find((p) => p.code === req.partner)!;
  const end = addDays(req.start, req.nights);
  return {
    language: req.language,
    partner: { nameMention: partner.name, confidence: 0.9 },
    dates: { startDate: req.start, endDate: end, flexibleDays: null, evidence: null },
    durationDays: req.nights + 1,
    nights: req.nights,
    guests: { adults: req.adults, children: req.children ?? 0, guides: req.guides ?? 0, evidence: null },
    destinations: req.areas.map((a) => ({ mention: PROVINCE[a], province: PROVINCE[a], evidence: null })),
    hotelStars: Number(req.star[0]),
    itinerary: req.itinerary?.map((d) => ({ ...d, hotelStars: null, mealNotes: { breakfast: null, lunch: null, dinner: null } })) ?? [],
    budget: { amountPerPerson: req.budget ?? null, currency: req.budget ? 'USD' : null, evidence: null },
    market: MARKET[req.market].countries[0],
    dietary: req.dietary ?? [],
    noShopping: req.noShopping ?? false,
    visaNeeded: null,
    otherRequests: req.otherRequests ?? [],
    missing: [],
    fieldConfidence: { partner: 0.9, dates: 0.95, guests: 0.95, destinations: 0.9, hotelStars: 0.9, budget: req.budget ? 0.9 : null, market: 0.85 },
  };
}

async function insertRequest(c: Client, cat: Catalog, req: RequestDef) {
  const star = await one<{ id: number }>(c, `SELECT id FROM star_tier WHERE code=$1`, [req.star]);
  const row = await one<{ id: number }>(c,
    `INSERT INTO tour_request (partner_agent_id, request_code, start_date, end_date, nights, adult_count, child_count, guide_count, requirements, source_text, extraction,
       star_tier_id, market_segment_id, budget_per_person, budget_currency, created_at)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16) RETURNING id`,
    [cat.partners[req.partner]!.id, req.code, req.start, addDays(req.start, req.nights), req.nights, req.adults, req.children ?? 0, req.guides ?? 0,
      req.requirements, req.sourceText, JSON.stringify(extraction(req)), star.id, cat.markets[req.market], req.budget ?? null, req.budget ? 'USD' : null,
      vnTs(addDays(TODAY, -((req.code.length * 7) % 12) - 1), 9)]);
  await insertMany(c, 'tour_request_area', ['tour_request_id', 'administrative_area_id'], req.areas.map((a) => [row.id, cat.areas[a]]), '');
  return row.id;
}

const CSV_HEAD = ['[TOUR_CODE] Mã tour / Tour code / 团号', '[NAME] Họ tên / Full name / 姓名', '[NATIONALITY] Quốc tịch / Nationality / 国籍',
  '[GUIDE] Hướng dẫn viên', '[ITINERARY] Lịch trình', '[HOTEL] Khách sạn', '[MEAL] Ăn uống', '[TRANSPORT] Xe', '[SAFETY] An toàn', '[VALUE] Giá trị', '[OVERALL] Tổng thể',
  '[RECOMMEND] Giới thiệu (0–10)', '[BEST] Điều hài lòng nhất', '[IMPROVE] Điều cần cải thiện', '[CONSENT] Đồng ý liên hệ'];
const cell = (v: unknown) => `"${String(v ?? '').replaceAll('"', '""')}"`;

export async function loadCurrent(c: Client, cat: Catalog, templates: Record<string, TemplateRow>, outDir: string, liveAnswers: AnswerRow[]) {
  const r = rng(271215);
  const asUser = (code: string) => c.query(`SELECT set_config('app.user_id', $1, false)`, [String(cat.users[code])]);

  /* Yêu cầu trình diễn AI (chưa có báo giá: để demo gợi ý/nháp từ đầu) */
  const reqIds: Record<string, number> = {};
  for (const req of REQUESTS) {
    await asUser(req.seller ?? 'SALE-01');
    reqIds[req.code] = await insertRequest(c, cat, req);
  }

  /* Yêu cầu thường + báo giá ở mọi trạng thái (tạo "hôm nay", dùng giá 2027) */
  const counts: Record<string, number> = {};
  for (const [code, partner, market, start, nights, pax, areas, tk, state] of FILLER) {
    const seller = r.chance(0.5) ? 'SALE-01' : 'SALE-02';
    await asUser(seller);
    const req: RequestDef = { code, partner, market, start, nights, adults: pax, areas, star: '4_STD', language: MARKET[market].lang,
      sourceText: `Yêu cầu từ ${PARTNERS.find((p) => p.code === partner)!.name}: ${nights + 1} ngày ${areas.map((a) => PROVINCE[a]).join(' – ')}, ${pax} khách, khởi hành ${start}.`,
      requirements: 'Khách sạn 4 sao, xe đời mới.' };
    const rid = await insertRequest(c, cat, req);
    if (state === 'NONE') continue;
    const tpl = templates[tk]!;
    const def = MARKET[market];
    const q = await createQuotation(c, cat, {
      template: tpl, partnerId: cat.partners[partner]!.id, marketId: cat.markets[market], sellerId: cat.users[seller]!, start, pax,
      markup: Math.max(12, def.markup[0] + 2), number: quoteNumber(TODAY, 'C'), period: 'B', validUntil: addDays(TODAY, 30), nonce: `C${code.slice(-4)}`, requestId: rid,
    });
    await c.query(`UPDATE tour_request SET updated_at = now() WHERE id=$1`, [rid]);
    if (state === 'PENDING_APPROVAL') {
      await c.query(`UPDATE quotation SET approval_status='PENDING' WHERE id=$1`, [q.quotationId]);
      await c.query(`INSERT INTO quotation_approval (quotation_id, action, comment, actor_id) VALUES ($1,'SUBMIT','Biên lợi nhuận 12%, nhờ chị duyệt giúp',$2)`, [q.quotationId, cat.users[seller]]);
    }
    if (['SENT', 'UNDER_REVIEW', 'CONFIRMED', 'CANCELLED'].includes(state)) await c.query(`SELECT send_quotation($1, NULL)`, [q.quotationId]);
    if (state === 'UNDER_REVIEW') await c.query(`SELECT mark_quotation_under_review($1, $2)`, [q.quotationId, 'Khách xin giảm 5% và đổi khách sạn ngày 2']);
    if (state === 'CONFIRMED') await c.query(`SELECT confirm_quotation($1)`, [q.quotationId]);
    if (state === 'CANCELLED') await c.query(`SELECT cancel_quotation($1, $2)`, [q.quotationId, 'Đại lý báo đoàn hoãn sang quý 3']);
    counts[state] = (counts[state] ?? 0) + 1;
  }

  /* Đoàn tháng 12: đã đi xong chờ feedback (kèm file CSV để nhập), đang chạy, chuẩn bị */
  mkdirSync(outDir, { recursive: true });
  await c.query(`SET CONSTRAINTS ALL IMMEDIATE`);
  await c.query(`ALTER TABLE quotation DISABLE TRIGGER log_quotation_status`);
  await c.query(`SET CONSTRAINTS ALL DEFERRED`);
  const live: { number: string; status: string; market: string; token: string | null; csv: string | null }[] = [];
  {
    for (const [code, partner, market, tk, start, pax, status] of LIVE_GROUPS) {
      const tpl = templates[tk]!;
      const req: RequestDef = { code, partner, market, start, nights: tpl.def.days.length - 1, adults: pax,
        areas: [...new Set(tpl.def.days.map((d) => d.area))], star: '4_STD', language: MARKET[market].lang,
        sourceText: `Đoàn ${pax} khách ${MARKET[market].name}, ${tpl.def.name}.`, requirements: '' };
      const rid = await insertRequest(c, cat, req);
      const trip = await bookedTrip(c, cat, tpl, market, start, pax, r, status, rid, 'SALE-01');
      const token = (await one<{ feedback_token: string }>(c, `SELECT feedback_token FROM travel_group WHERE id=$1`, [trip.groupId])).feedback_token;
      await insertMany(c, 'group_guest', ['group_id', 'full_name', 'nationality', 'needs_visa', 'visa_status'],
        Array.from({ length: pax }, (_, i) => [trip.groupId, `Khách ${i + 1} – ${trip.number}`, MARKET[market].nationality[0], market === 'IN' || market === 'CN', market === 'IN' ? 'DELIVERED' : 'READY']), '');
      let csv: string | null = null;
      if (status === 'AWAITING_FEEDBACK') {
        const people = generateTrip(r, { template: tk, market, date: start, pax, entities: trip.entities });
        const cn = MARKET[market].source === 'WENJUANXING';
        const lines = [[cn ? '提交答卷时间' : 'Dấu thời gian', ...CSV_HEAD].map(cell).join(',')];
        people.forEach((p, i) => {
          lines.push([`${addDays(trip.end, 1 + (i % 3))} ${String(8 + (i % 10)).padStart(2, '0')}:${String((i * 7) % 60).padStart(2, '0')}`, trip.number, p.name, p.nationality,
            p.ratings.GUIDE, p.ratings.ITINERARY, p.ratings.HOTEL, p.ratings.MEAL, p.ratings.TRANSPORT, p.ratings.SAFETY, p.ratings.VALUE, p.ratings.OVERALL,
            p.recommend, p.best ?? '', p.improve ?? '', p.consent ? 'Có' : 'Không'].map(cell).join(','));
          if (p.opinions.length)
            liveAnswers.push({ quotationNumber: trip.number, template: tk, market: p.market, hash: `csv:${trip.number}:${i + 2}`, respondent: p.name, nationality: p.nationality,
              opinions: p.opinions.map((o) => ({ rule: o.ruleId, aspect: o.aspect, polarity: o.pol, targetType: o.targetType, targetKey: o.target, targetId: 0, quote: o.quote })) });
        });
        csv = `feedback-${trip.number}-${cn ? 'wenjuanxing' : 'google-form'}.csv`;
        writeFileSync(`${outDir}/${csv}`, `\uFEFF${lines.join('\r\n')}\r\n`);
      }
      live.push({ number: trip.number, status, market, token, csv });
    }
  }
  await c.query(`SET CONSTRAINTS ALL IMMEDIATE`);
  await c.query(`ALTER TABLE quotation ENABLE TRIGGER log_quotation_status`);
  await c.query(`SET CONSTRAINTS ALL DEFERRED`);
  log(`Hiện tại: ${REQUESTS.length + FILLER.length + LIVE_GROUPS.length} yêu cầu tour; báo giá ${JSON.stringify(counts)}; ${live.length} đoàn tháng 12.`);
  return { reqIds, live };
}
export { AREAS };
