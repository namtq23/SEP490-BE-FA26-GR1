import { sql } from 'kysely';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { withTransaction } from '../../src/db/transaction.js';
import { addDays, createE2EContext, login, uniqueSuffix, type E2EContext } from './setup.js';

/**
 * Form feedback của hệ thống (thay Google Form / 问卷星): Sale lấy link theo báo giá, khách mở link công khai
 * không đăng nhập, gửi điểm + nhận xét; phản hồi hiện trong feedback của báo giá với nguồn WEB_FORM.
 */
describe('E2E: feedback web form', () => {
  let ctx: E2EContext;
  const sfx = uniqueSuffix();
  const s: Record<string, number> = {};
  let saleToken = '';
  let adminToken = '';
  let formToken = '';
  const api = () => request(ctx.app);
  const asSale = (r: request.Test) => r.set('authorization', `Bearer ${saleToken}`);

  beforeAll(async () => {
    ctx = createE2EContext();
    adminToken = await login(ctx.app, 'admin@bbk.local');
    saleToken = await login(ctx.app, 'SALE-02');
    const seg = await api()
      .post('/api/v1/catalog/market-segments')
      .set('authorization', `Bearer ${adminToken}`)
      .send({ code: `FW_${sfx}`, name: `Web form ${sfx}`, countries: ['KR'] })
      .expect(201);
    s.segmentId = seg.body.id;
    const saleId = (await asSale(api().get('/api/v1/auth/me')).expect(200)).body.id;
    await withTransaction(ctx.database.db, saleId, async (trx) => {
      const partner = await trx
        .insertInto('partnerAgent')
        .values((eb) => ({
          ownerUserId: eb.selectFrom('appUser').select('id').where('employeeCode', '=', 'SALE-02'),
          code: `FWP-${sfx}`,
          name: `Web Form Travel ${sfx}`,
        }))
        .returning('id')
        .executeTakeFirstOrThrow();
      const tour = await trx
        .insertInto('tour')
        .values({ code: `TFW-${sfx}`, name: 'Đà Nẵng – Hội An 3N2Đ', durationDays: 3, createdBy: saleId })
        .returning('id')
        .executeTakeFirstOrThrow();
      Object.assign(s, { partnerId: partner.id, tourId: tour.id, saleId });
    });
    s.quotationId = (
      await asSale(api().post('/api/v1/quotations'))
        .send({
          tourId: s.tourId,
          partnerAgentId: s.partnerId,
          marketSegmentId: s.segmentId,
          startDate: addDays(40),
          endDate: addDays(42),
          payingGuestCount: 10,
          currencyCode: 'USD',
          exchangeRateBaseCurrency: 'VND',
          exchangeRate: 25000,
          markupPercent: 10,
          validUntil: addDays(30),
        })
        .expect(201)
    ).body.id;
    // Đoàn đang chạy (hôm nay là ngày cuối tour). Luồng chốt báo giá / tạo đoàn đã có e2e riêng.
    await ctx.database.db.transaction().execute(async (trx) => {
      await sql`SET LOCAL session_replication_role = replica`.execute(trx);
      await sql`UPDATE bbk_travel.quotation
        SET status = 'CONFIRMED', sent_at = now(), confirmed_at = now(),
            start_date = ${addDays(-2)}, end_date = ${addDays(0)}
        WHERE id = ${s.quotationId}`.execute(trx);
      const { rows } = await sql<{ id: number }>`INSERT INTO bbk_travel.travel_group
          (name, tour_id, quotation_id, partner_agent_id, seller_id, start_date, end_date, status)
        VALUES (${'Đoàn web form ' + sfx}, ${s.tourId}, ${s.quotationId}, ${s.partnerId}, ${s.saleId},
                ${addDays(-2)}, ${addDays(0)}, 'RUNNING')
        RETURNING id`.execute(trx);
      s.groupId = rows[0]!.id;
    });
  });

  afterAll(async () => {
    try {
      if (s.segmentId)
        await api()
          .patch(`/api/v1/catalog/market-segments/${s.segmentId}/status`)
          .set('authorization', `Bearer ${adminToken}`)
          .send({ disabled: true })
          .expect(200);
    } finally {
      await ctx?.database.close();
    }
  });

  it('gives the Sale an unguessable form token for the group', async () => {
    const res = await asSale(api().get(`/api/v1/quotations/${s.quotationId}/feedback-form`)).expect(200);
    expect(res.body).toMatchObject({ open: true, groupStatus: 'RUNNING' });
    expect(res.body.token).toMatch(/^[0-9a-f]{32}$/);
    formToken = res.body.token;
  });

  it('serves the public form without login', async () => {
    const res = await api().get(`/api/v1/public/feedback/${formToken}`).expect(200);
    expect(res.body).toMatchObject({ tourName: 'Đà Nẵng – Hội An 3N2Đ', open: true });
    const codes = res.body.questions.map((q: { code: string }) => q.code);
    expect(codes).toEqual(expect.arrayContaining(['NAME', 'GUIDE', 'OVERALL', 'RECOMMEND']));
    expect(codes).not.toContain('TOUR_CODE');
  });

  it('rejects malformed and unknown tokens', async () => {
    await api().get('/api/v1/public/feedback/not-a-token').expect(400);
    await api()
      .get(`/api/v1/public/feedback/${'0'.repeat(32)}`)
      .expect(404);
  });

  it('stores a guest submission as a WEB_FORM response with its ratings', async () => {
    await api()
      .post(`/api/v1/public/feedback/${formToken}`)
      .send({
        language: 'en',
        name: 'Kim Min-ji',
        nationality: 'Korea',
        ratings: { GUIDE: 5, OVERALL: 4, UNKNOWN_CODE: 3 },
        recommend: 9,
        best: 'Friendly guide',
        improve: 'Longer stop in Hoi An',
        consent: true,
      })
      .expect(201);
    const summary = await asSale(api().get(`/api/v1/quotations/${s.quotationId}/feedback`)).expect(200);
    expect(summary.body.count).toBe(1);
    expect(summary.body.responses[0]).toMatchObject({
      source: 'WEB_FORM',
      respondentName: 'Kim Min-ji',
      recommendScore: 9,
      ratings: { GUIDE: 5, OVERALL: 4 },
    });
  });

  it('ignores honeypot submissions and requires at least one answer', async () => {
    await api()
      .post(`/api/v1/public/feedback/${formToken}`)
      .send({ language: 'vi', ratings: { GUIDE: 1 }, website: 'http://spam' })
      .expect(201);
    await api()
      .post(`/api/v1/public/feedback/${formToken}`)
      .send({ language: 'vi', ratings: {} })
      .expect(422);
    const summary = await asSale(api().get(`/api/v1/quotations/${s.quotationId}/feedback`)).expect(200);
    expect(summary.body.count).toBe(1);
  });

  it('closes the form once the group is done', async () => {
    await ctx.database.db.transaction().execute(async (trx) => {
      await sql`SET LOCAL session_replication_role = replica`.execute(trx);
      await sql`UPDATE bbk_travel.travel_group SET status = 'DONE', completed_at = now() WHERE id = ${s.groupId}`.execute(
        trx,
      );
    });
    const form = await api().get(`/api/v1/public/feedback/${formToken}`).expect(200);
    expect(form.body.open).toBe(false);
    await api()
      .post(`/api/v1/public/feedback/${formToken}`)
      .send({ language: 'vi', ratings: { OVERALL: 5 } })
      .expect(422);
  });
});
