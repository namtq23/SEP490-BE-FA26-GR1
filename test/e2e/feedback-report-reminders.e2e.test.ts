import { sql } from 'kysely';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { withTransaction } from '../../src/db/transaction.js';
import { addDays, createE2EContext, login, uniqueSuffix, type E2EContext } from './setup.js';

/**
 * UC-D08: báo cáo feedback (GET /feedback-report) và hai loại nhắc việc trong GET /notifications:
 * Sale — tour đã kết thúc ≥3 ngày chưa có feedback; nhân viên visa — đoàn sắp đi còn khách chưa xong visa.
 */
describe('E2E: UC-D08 feedback report and reminders', () => {
  let ctx: E2EContext;
  const sfx = uniqueSuffix();
  const s: Record<string, number> = {};
  const tokens: Record<string, string> = {};
  const as = (who: 'admin' | 'staff' | 'sale' | 'head') => (r: request.Test) =>
    r.set('authorization', `Bearer ${tokens[who]}`);
  const api = () => request(ctx.app);

  beforeAll(async () => {
    ctx = createE2EContext();
    tokens.admin = await login(ctx.app, 'admin@bbk.local');
    tokens.staff = await login(ctx.app, 'NV-LT');
    tokens.sale = await login(ctx.app, 'SALE-02');

    const seg = await as('admin')(api().post('/api/v1/catalog/market-segments'))
      .send({ code: `FR_${sfx}`, name: `Feedback ${sfx}`, countries: ['JP'] })
      .expect(201);
    s.segmentId = seg.body.id;

    const saleId = (await as('sale')(api().get('/api/v1/auth/me')).expect(200)).body.id;
    s.staffId = (await as('staff')(api().get('/api/v1/auth/me')).expect(200)).body.id;
    await withTransaction(ctx.database.db, saleId, async (trx) => {
      const partner = await trx
        .insertInto('partnerAgent')
        .values((eb) => ({
          ownerUserId: eb.selectFrom('appUser').select('id').where('employeeCode', '=', 'SALE-02'),
          code: `FRP-${sfx}`,
          name: `Feedback Travel ${sfx}`,
        }))
        .returning('id')
        .executeTakeFirstOrThrow();
      const tour = await trx
        .insertInto('tour')
        .values({ code: `TRF-${sfx}`, name: 'Hạ Long 2N1Đ', durationDays: 2, createdBy: saleId })
        .returning('id')
        .executeTakeFirstOrThrow();
      Object.assign(s, { partnerId: partner.id, tourId: tour.id, saleId });
    });

    const newQuote = async () =>
      (
        await as('sale')(api().post('/api/v1/quotations'))
          .send({
            tourId: s.tourId,
            partnerAgentId: s.partnerId,
            marketSegmentId: s.segmentId,
            startDate: addDays(40),
            endDate: addDays(41),
            payingGuestCount: 10,
            currencyCode: 'USD',
            exchangeRateBaseCurrency: 'VND',
            exchangeRate: 25000,
            markupPercent: 10,
            validUntil: addDays(30),
          })
          .expect(201)
      ).body.id as number;
    s.quotationId = await newQuote();
    s.visaQuotationId = await newQuote();
    // Giả lập báo giá đã chốt, đoàn đang chạy và tour đã kết thúc 5 ngày trước. Luồng gửi/xác nhận/chuyển
    // trạng thái đoàn đã có e2e riêng; ở đây bỏ qua trigger khoá để đặt thẳng trạng thái và lùi ngày.
    await ctx.database.db.transaction().execute(async (trx) => {
      await sql`SET LOCAL session_replication_role = replica`.execute(trx);
      await sql`UPDATE bbk_travel.quotation
        SET status = 'CONFIRMED', sent_at = now(), confirmed_at = now(),
            start_date = ${addDays(-6)}, end_date = ${addDays(-5)}
        WHERE id = ${s.quotationId}`.execute(trx);
      const { rows } = await sql<{ id: number }>`INSERT INTO bbk_travel.travel_group
          (name, tour_id, quotation_id, partner_agent_id, seller_id, start_date, end_date, status)
        VALUES (${'Đoàn feedback ' + sfx}, ${s.tourId}, ${s.quotationId}, ${s.partnerId}, ${s.saleId},
                ${addDays(-6)}, ${addDays(-5)}, 'RUNNING')
        RETURNING id`.execute(trx);
      s.feedbackGroupId = rows[0]!.id;
    });
  });

  afterAll(async () => {
    try {
      if (s.segmentId)
        await as('admin')(api().patch(`/api/v1/catalog/market-segments/${s.segmentId}/status`))
          .send({ disabled: true })
          .expect(200);
    } finally {
      await ctx?.database.close();
    }
  });

  it('reminds the Sale about an ended tour that still has no feedback', async () => {
    const res = await as('sale')(api().get('/api/v1/notifications')).query({ pageSize: 100 }).expect(200);
    expect(res.body.data).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          kind: 'feedback_missing',
          link: `/customer-groups?group=${s.feedbackGroupId}&tab=feedback`,
        }),
      ]),
    );
  });

  it('reminds visa staff about a group departing within 7 days with guests still pending visa', async () => {
    await withTransaction(ctx.database.db, s.saleId!, async (trx) => {
      const group = await trx
        .insertInto('travelGroup')
        .values({
          name: `Đoàn D08 ${sfx}`,
          tourId: s.tourId!,
          quotationId: s.visaQuotationId!,
          partnerAgentId: s.partnerId!,
          sellerId: s.saleId!,
          startDate: addDays(3),
          endDate: addDays(5),
        })
        .returning('id')
        .executeTakeFirstOrThrow();
      await trx
        .insertInto('groupGuest')
        .values([
          { groupId: group.id, fullName: 'KHÁCH A', nationality: 'JP', visaStatus: 'MISSING' },
          { groupId: group.id, fullName: 'KHÁCH B', nationality: 'JP', visaStatus: 'PROCESSING' },
          { groupId: group.id, fullName: 'KHÁCH C', nationality: 'JP', visaStatus: 'DELIVERED' },
          { groupId: group.id, fullName: 'KHÁCH D', nationality: 'VN', needsVisa: false },
        ])
        .execute();
      const req = await trx
        .insertInto('groupServiceRequest')
        .values({ groupId: group.id, kind: 'VISA', assignedTo: s.staffId!, status: 'SUBMITTED' })
        .returning('id')
        .executeTakeFirstOrThrow();
      Object.assign(s, { groupId: group.id, requestId: req.id });
    });

    const res = await as('staff')(api().get('/api/v1/notifications')).query({ pageSize: 100 }).expect(200);
    const reminder = res.body.data.find(
      (n: { kind: string; link: string }) =>
        n.kind === 'group_visa_pending' &&
        n.link === `/visa-transport?group=${s.groupId}&request=${s.requestId}`,
    );
    expect(reminder?.title).toContain('còn 2 khách chưa xong visa');
  });

  it('reports average scores by tour, partner, month and criterion', async () => {
    await withTransaction(ctx.database.db, s.saleId!, async (trx) => {
      for (const [i, guide, hotel, recommend] of [
        [1, 5, 4, 9],
        [2, 3, 4, 7],
      ] as const) {
        const f = await trx
          .insertInto('quotationFeedback')
          .values({
            quotationId: s.quotationId!,
            groupId: s.feedbackGroupId!,
            source: 'GOOGLE_FORM',
            recommendScore: recommend,
            responseHash: `${sfx}-${i}`.padEnd(64, '0').slice(0, 64),
            importedBy: s.saleId!,
          })
          .returning('id')
          .executeTakeFirstOrThrow();
        await trx
          .insertInto('quotationFeedbackScore')
          .values([
            { feedbackId: f.id, criterionCode: 'GUIDE', rating: guide },
            { feedbackId: f.id, criterionCode: 'HOTEL', rating: hotel },
          ])
          .execute();
      }
    });

    const res = await as('sale')(api().get('/api/v1/feedback-report'))
      .query({ partnerAgentId: s.partnerId })
      .expect(200);
    expect(res.body.criteria).toEqual(expect.arrayContaining([{ code: 'GUIDE', name: 'Hướng dẫn viên' }]));
    expect(res.body.total).toMatchObject({ quotations: 1, responses: 2, overall: 4, averageRecommend: 8 });
    expect(res.body.total.averages).toMatchObject({ GUIDE: 4, HOTEL: 4, MEAL: null });
    expect(res.body.byPartner).toEqual([
      expect.objectContaining({ partnerAgentId: s.partnerId, quotations: 1 }),
    ]);
    expect(res.body.byMonth).toEqual([
      expect.objectContaining({ month: addDays(-5).slice(0, 7), responses: 2 }),
    ]);
    expect(res.body.byTour[0]).toMatchObject({ quotationId: s.quotationId, tourName: 'Hạ Long 2N1Đ' });
  });

  it('rejects a reversed month range', async () => {
    await as('sale')(api().get('/api/v1/feedback-report'))
      .query({ from: '2026-12', to: '2026-01' })
      .expect(400);
  });
});
