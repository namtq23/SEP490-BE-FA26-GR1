import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { withTransaction } from '../../src/db/transaction.js';
import { toursRepository } from '../../src/modules/tours/tours.repository.js';
import { createE2EContext, login, uniqueSuffix, type E2EContext } from './setup.js';

describe('Tour 01–03: real DB templates', () => {
  let ctx: E2EContext;
  let token: string;
  let otherToken: string;
  let tourId: number;
  let serviceIds: number[] = [];
  const suffix = uniqueSuffix();
  const auth = (r: request.Test) => r.set('authorization', `Bearer ${token}`);
  const input = (description: string) => ({
    description,
    serviceCategory: 'DINING',
    quantity: 2,
    unit: 'khách',
  });
  const api = () => request(ctx.app);
  beforeAll(async () => {
    ctx = createE2EContext();
    token = await login(ctx.app, 'SALE-01');
    otherToken = await login(ctx.app, 'SALE-02');
  });
  afterAll(async () => {
    if (ctx && tourId)
      await withTransaction(ctx.database.db, 2, async (trx) => {
        const days = await trx.selectFrom('tourDay').select('id').where('tourId', '=', tourId).execute();
        if (days.length)
          await trx
            .deleteFrom('tourItem')
            .where(
              'tourDayId',
              'in',
              days.map((d) => d.id),
            )
            .execute();
        await trx.deleteFrom('tourDay').where('tourId', '=', tourId).execute();
        await trx.deleteFrom('tour').where('id', '=', tourId).execute();
      });
    await ctx?.database.close();
  });
  it('requires auth and validates complete days', async () => {
    await api().get('/api/v1/tours').expect(401);
    await auth(api().post('/api/v1/tours'))
      .send({ name: suffix, durationDays: 2, dayTitles: ['A'] })
      .expect(400);
  });
  it('creates all days and reads persisted detail', async () => {
    const r = await auth(api().post('/api/v1/tours'))
      .send({ name: `Tour ${suffix}`, durationDays: 2, dayTitles: ['Hà Nội', 'Hạ Long'] })
      .expect(201);
    tourId = r.body.id;
    // Mã dễ đọc TM-<id> (TM = Tour Mẫu); tour mới là Nháp.
    expect(r.body.code).toBe(`TM-${String(tourId).padStart(4, '0')}`);
    expect(r.body.status).toBe('DRAFT');
    expect(r.body.days.map((d: { dayNumber: number }) => d.dayNumber)).toEqual([1, 2]);
    const detail = await auth(api().get(`/api/v1/tours/${tourId}`)).expect(200);
    expect(detail.body.name).toBe(`Tour ${suffix}`);
  });
  it('lists shared templates with pagination/search/duration; only the creator edits', async () => {
    const r = await auth(api().get('/api/v1/tours'))
      .query({ search: suffix, durationDays: 2, page: 1, pageSize: 1 })
      .expect(200);
    expect(r.body.meta.total).toBe(1);
    expect(r.body.data[0].plannedDayCount).toBe(0);
    for (const day of [1, 2])
      await auth(api().put(`/api/v1/tours/${tourId}/days/${day}`))
        .send({ title: day === 1 ? 'Hà Nội' : 'Hạ Long', description: null, items: [] })
        .expect(200);
    expect(r.body.data[0].createdByName).toBeTruthy();
    const other = (req: request.Test) => req.set('authorization', `Bearer ${otherToken}`);
    // Nháp chỉ người tạo thấy.
    expect((await other(api().get('/api/v1/tours')).query({ search: suffix })).body.meta.total).toBe(0);
    await other(api().get(`/api/v1/tours/${tourId}`)).expect(404);
    // Hoàn tất cần mỗi ngày có tiêu đề + dịch vụ.
    const incomplete = await auth(api().patch(`/api/v1/tours/${tourId}/status`))
      .send({ status: 'ACTIVE' })
      .expect(422);
    expect(incomplete.body.details).toEqual({ days: [1, 2] });
    for (const [day, title] of [
      [1, 'Hà Nội'],
      [2, 'Hạ Long'],
    ] as const)
      await auth(api().put(`/api/v1/tours/${tourId}/days/${day}`))
        .send({ title, description: null, items: [input('Bữa trưa')] })
        .expect(200);
    // Tour Nháp của người khác coi như không tồn tại.
    await other(api().patch(`/api/v1/tours/${tourId}/status`))
      .send({ status: 'ACTIVE' })
      .expect(404);
    await auth(api().patch(`/api/v1/tours/${tourId}/status`))
      .send({ status: 'ACTIVE' })
      .expect(200);
    const shared = await other(api().get('/api/v1/tours')).query({ search: suffix }).expect(200);
    expect(shared.body.meta.total).toBe(1);
    const mine = await other(api().get('/api/v1/tours')).query({ search: suffix, createdBy: 'me' });
    expect(mine.body.meta.total).toBe(0);
    const ranged = await other(api().get('/api/v1/tours')).query({ search: suffix, minDays: 3 });
    expect(ranged.body.meta.total).toBe(0);
    const creators = await other(api().get('/api/v1/tours/creators')).expect(200);
    expect(creators.body.some((c: { tourCount: number }) => c.tourCount > 0)).toBe(true);
    await other(api().get(`/api/v1/tours/${tourId}`)).expect(200);
    await other(api().patch(`/api/v1/tours/${tourId}`))
      .send({ name: 'X', durationDays: 2 })
      .expect(403);
    await other(api().put(`/api/v1/tours/${tourId}/days/1`))
      .send({ title: 'X', description: null, items: [] })
      .expect(403);
  });
  it('duplicates a shared template with days and services; the copy belongs to the caller', async () => {
    await auth(api().put(`/api/v1/tours/${tourId}/days/1`))
      .send({ title: 'Hà Nội', description: 'Gốc', items: [input('Phở sáng')] })
      .expect(200);
    const copy = await api()
      .post(`/api/v1/tours/${tourId}/duplicate`)
      .set('authorization', `Bearer ${otherToken}`)
      .send({})
      .expect(201);
    try {
      expect(copy.body.id).not.toBe(tourId);
      const code = `TM-${String(tourId).padStart(4, '0')}`;
      expect(copy.body).toMatchObject({
        name: `Tour ${suffix} – Bản sao 1`,
        code: `${code}-BS1`,
        status: 'DRAFT',
      });
      // Nhân bản từ bản sao vẫn đánh số theo tour gốc.
      const second = await api()
        .post(`/api/v1/tours/${copy.body.id}/duplicate`)
        .set('authorization', `Bearer ${otherToken}`)
        .send({})
        .expect(201);
      expect(second.body).toMatchObject({ name: `Tour ${suffix} – Bản sao 2`, code: `${code}-BS2` });
      await api()
        .delete(`/api/v1/tours/${second.body.id}`)
        .set('authorization', `Bearer ${otherToken}`)
        .expect(204);
      expect(copy.body.createdByName).toBeTruthy();
      expect(copy.body.days.map((d: { title: string }) => d.title)).toEqual(['Hà Nội', 'Hạ Long']);
      const item = copy.body.days[0].items[0];
      expect(item.description).toBe('Phở sáng');
      // Bản sao sửa độc lập: đổi bản sao không đụng bản gốc.
      await api()
        .put(`/api/v1/tours/${copy.body.id}/days/1`)
        .set('authorization', `Bearer ${otherToken}`)
        .send({ title: 'Premium', description: null, items: [] })
        .expect(200);
      const source = await auth(api().get(`/api/v1/tours/${tourId}`)).expect(200);
      expect(source.body.days[0].title).toBe('Hà Nội');
      expect(source.body.days[0].items).toHaveLength(1);
      await auth(api().post('/api/v1/tours/999999999/duplicate')).send({}).expect(404);
      // Xoá bản sao: chỉ người tạo (bản sao đang Nháp nên người khác thấy 404); xoá xong thì mất hẳn.
      await auth(api().delete(`/api/v1/tours/${copy.body.id}`)).expect(404);
      await api()
        .delete(`/api/v1/tours/${copy.body.id}`)
        .set('authorization', `Bearer ${otherToken}`)
        .expect(204);
      await auth(api().get(`/api/v1/tours/${copy.body.id}`)).expect(404);
      expect((await auth(api().get(`/api/v1/tours/${tourId}`)).expect(200)).body.days).toHaveLength(2);
    } finally {
      await withTransaction(ctx.database.db, 2, async (trx) => {
        const days = await trx
          .selectFrom('tourDay')
          .select('id')
          .where('tourId', '=', copy.body.id)
          .execute();
        if (days.length)
          await trx
            .deleteFrom('tourItem')
            .where(
              'tourDayId',
              'in',
              days.map((d) => d.id),
            )
            .execute();
        await trx.deleteFrom('tourDay').where('tourId', '=', copy.body.id).execute();
        await trx.deleteFrom('tour').where('id', '=', copy.body.id).execute();
      });
    }
    await auth(api().put(`/api/v1/tours/${tourId}/days/1`))
      .send({ title: 'Hà Nội', description: null, items: [] })
      .expect(200);
  });
  it('saves a day and manual service units without mock prices', async () => {
    const r = await auth(api().put(`/api/v1/tours/${tourId}/days/1`))
      .send({ title: 'Hà Nội', description: 'Đi Hạ Long', items: [input('Nhà hàng A'), input('Nhà hàng B')] })
      .expect(200);
    serviceIds = r.body.days[0].items.map((i: { id: number }) => i.id);
    expect(r.body.days[0].items[0]).toMatchObject({ quantity: 2, unit: 'khách', serviceCategory: 'DINING' });
    expect(r.body.days[0].description).toBe('Đi Hạ Long');
  });
  it('reorders without losing IDs and rolls back invalid foreign IDs', async () => {
    const reversed = [
      { ...input('Nhà hàng B'), id: serviceIds[1] },
      { ...input('Nhà hàng A'), id: serviceIds[0] },
    ];
    const r = await auth(api().put(`/api/v1/tours/${tourId}/days/1`))
      .send({ title: 'Hà Nội', description: 'Đã sửa', items: reversed })
      .expect(200);
    expect(r.body.days[0].items.map((i: { id: number }) => i.id)).toEqual([...serviceIds].reverse());
    await auth(api().put(`/api/v1/tours/${tourId}/days/2`))
      .send({ title: 'Không được lưu', description: null, items: [{ ...input('X'), id: serviceIds[0] }] })
      .expect(422);
    const detail = await auth(api().get(`/api/v1/tours/${tourId}`)).expect(200);
    expect(detail.body.days[1].title).toBe('Hạ Long');
    expect(detail.body.days[0].items).toHaveLength(2);
  });
  it('resizes only empty days and rejects out-of-range day writes', async () => {
    await auth(api().patch(`/api/v1/tours/${tourId}`))
      .send({ name: suffix, durationDays: 1 })
      .expect(422);
    await auth(api().put(`/api/v1/tours/${tourId}/days/2`))
      .send({ title: '', description: null, items: [] })
      .expect(200);
    const smaller = await auth(api().patch(`/api/v1/tours/${tourId}`))
      .send({ name: suffix, durationDays: 1 })
      .expect(200);
    expect(smaller.body.days).toHaveLength(1);
    const bigger = await auth(api().patch(`/api/v1/tours/${tourId}`))
      .send({ name: suffix, durationDays: 3 })
      .expect(200);
    expect(bigger.body.days).toHaveLength(3);
    await auth(api().put(`/api/v1/tours/${tourId}/days/4`))
      .send({ title: '', description: null, items: [] })
      .expect(422);
  });
  it('excludes quotation-bound programs from template reads and edits', async () => {
    // Roll back the entire fixture: DB intentionally prohibits physical quotation deletion.
    const rollback = new Error('ROLLBACK_QUOTATION_FIXTURE');
    await expect(
      withTransaction(ctx.database.db, 2, async (trx) => {
        const partner = await trx
          .insertInto('partnerAgent')
          .values((eb) => ({
            ownerUserId: eb.selectFrom('appUser').select('id').where('employeeCode', '=', 'SALE-01'),
            code: `TOUR-${suffix}`,
            name: 'Tour E2E partner',
          }))
          .returning('id')
          .executeTakeFirstOrThrow();
        const segment = await trx
          .insertInto('marketSegment')
          .values({ code: `TOUR-${suffix}`, name: 'Tour E2E segment' })
          .returning('id')
          .executeTakeFirstOrThrow();
        await trx
          .insertInto('quotation')
          .values({
            tourId,
            partnerAgentId: partner.id,
            marketSegmentId: segment.id,
            createdBy: 2,
            quotationNumber: `TOUR-${suffix}`,
            startDate: '2027-01-01',
            endDate: '2027-01-03',
            payingGuestCount: 10,
            currencyCode: 'USD',
            exchangeRateBaseCurrency: 'VND',
            exchangeRate: 26000,
            validUntil: '2026-12-31',
          })
          .returning('id')
          .executeTakeFirstOrThrow();
        const list = await toursRepository.list(trx, 2, { search: suffix, page: 1, pageSize: 20 });
        expect(list.rows).toHaveLength(0);
        expect(await toursRepository.find(trx, tourId, 2)).toBeUndefined();
        throw rollback;
      }),
    ).rejects.toBe(rollback);
  });
});
